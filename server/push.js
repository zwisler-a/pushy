// Building and sending web push messages through Firebase Cloud Messaging.
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";

// FCM drops a message that could not be delivered within this time instead of showing it hours later.
export const DEFAULT_TTL = Number(process.env.DEFAULT_TTL ?? 24 * 60 * 60);

// Error codes after which a token will never work again.
const DEAD_TOKEN_ERRORS = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
]);

export async function createFirebaseSender(keyPath = process.env.FCM_KEY_PATH ?? "./key.json") {
    const {initializeApp, cert} = await import("firebase-admin/app");
    const {getMessaging} = await import("firebase-admin/messaging");
    const app = initializeApp({credential: cert(JSON.parse(readFileSync(keyPath, "utf8")))});
    const messaging = getMessaging(app);
    return messages => messaging.sendEach(messages);
}

// "${a.b}" placeholders are replaced with values from `context`; unknown paths become "".
// "${a|b|c}" takes the first alternative that is not empty (webhook payloads differ per event type).
// Plain substitution only: templates are never evaluated as code.
export function renderTemplate(template, context) {
    const lookup = path => {
        const value = path.split(".").reduce((v, key) => (v == null ? undefined : v[key]), context);
        if (value == null) return "";
        return typeof value === "object" ? JSON.stringify(value) : String(value);
    };
    return String(template).replace(/\$\{\s*([\w$.|\s-]+?)\s*}/g, (_, paths) => {
        for (const path of paths.split("|")) {
            const value = lookup(path.trim());
            if (value !== "") return value;
        }
        return "";
    });
}

const str = v => (v == null || v === "" ? undefined : String(v));

// Priority levels, like Android notification importance. Native apps create one notification channel
// per topic with the importance of the first message; min/low are delivered without waking the phone.
export const PRIORITIES = ["min", "low", "default", "high", "urgent"];

// Accepts the fields of a request (JSON body, form body, query string) and returns a clean notification.
export function parseNotification(input, text) {
    const n = {
        topic: str(input.topic) ?? "/",
        title: str(input.title) ?? "Notification",
        body: str(input.body) ?? str(input.message) ?? str(text) ?? "",
        url: str(input.url) ?? str(input.link),
        imageUrl: str(input.imageUrl) ?? str(input.image),
        iconUrl: str(input.iconUrl) ?? str(input.icon),
        tag: str(input.tag),
        ttl: input.ttl != null && input.ttl !== "" ? Number(input.ttl) : DEFAULT_TTL,
        priority: str(input.priority) ?? "default",
        // Small icon in the Android app (status bar), e.g. "check", "warning"; unknown names show the bell.
        symbol: str(input.symbol),
        // Accent colour in the Android app, "#rrggbb".
        color: str(input.color),
        device: input.device != null && input.device !== "" ? Number(input.device) : undefined,
    };
    if (!PRIORITIES.includes(n.priority)) throw httpError(400, `priority must be one of ${PRIORITIES.join(", ")}`);
    const quiet = n.priority === "min" || n.priority === "low";
    n.urgency = ["very-low", "low", "normal", "high"].includes(input.urgency) ? input.urgency : quiet ? "normal" : "high";
    if (n.symbol && !/^[a-z0-9_]{1,32}$/.test(n.symbol)) throw httpError(400, "symbol must be a lowercase icon name");
    if (n.color && !/^#[0-9a-fA-F]{6}$/.test(n.color)) throw httpError(400, "color must look like #rrggbb");
    if (!Number.isFinite(n.ttl) || n.ttl < 0) throw httpError(400, "ttl must be a number of seconds");
    if (n.url && !/^https:\/\//.test(n.url)) throw httpError(400, "url must start with https://");
    return n;
}

export function httpError(status, message) {
    return Object.assign(new Error(message), {status, expose: true});
}

// One FCM message per device, so each device can report its own delivery receipt.
export function buildMessage(n, device, id, sentAt) {
    return device.type === "android" ? buildAndroidMessage(n, device, id, sentAt) : buildWebMessage(n, device, id, sentAt);
}

// Native app: addressed by its Firebase Installation ID (FCM's replacement for registration tokens,
// kept in the device's token column). A data-only message, so the app always builds the notification itself (icon, colour,
// channel per topic) and can send the receipt. Priority "high" is delivered at once even in Doze;
// Android keeps that up only as long as every such message ends in a visible notification, which the app does.
export function buildAndroidMessage(n, device, id, sentAt) {
    const quiet = n.priority === "min" || n.priority === "low";
    const data = {
        id, topic: n.topic, title: n.title, body: n.body, sentAt: String(sentAt), priority: n.priority,
        url: n.url, imageUrl: n.imageUrl, iconUrl: n.iconUrl, tag: n.tag, symbol: n.symbol, color: n.color,
    };
    for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key];
    return {
        fid: device.token,
        data,
        android: {
            priority: quiet ? "normal" : "high",
            ttl: Math.round(n.ttl * 1000),
            ...(n.tag ? {collapseKey: n.tag.slice(0, 64)} : {}),
        },
    };
}

export function buildWebMessage(n, device, id, sentAt) {
    const notification = {
        title: n.title,
        body: n.body,
        icon: n.iconUrl ?? "/icon-192.png",
        badge: "/badge-72.png",
        image: n.imageUrl,
        tag: n.tag,
        renotify: n.tag ? true : undefined,
        timestamp: sentAt,
        // Read by the service worker (sw: firebase-messaging-sw.js) for the delivery receipt.
        data: {id, deviceId: device.id, topic: n.topic, sentAt, url: n.url},
    };
    for (const key of Object.keys(notification)) if (notification[key] === undefined) delete notification[key];
    return {
        token: device.token,
        webpush: {
            // Urgency "high" lets the push service wake a sleeping phone at once; TTL drops stale messages.
            headers: {Urgency: n.urgency, TTL: String(Math.round(n.ttl))},
            notification,
            ...(n.url ? {fcmOptions: {link: n.url}} : {}),
        },
    };
}

// Sends `n` to every device subscribed to its topic (or to one device). Removes tokens FCM reports as dead.
export async function sendNotification(store, send, n) {
    const devices = n.device != null
        ? [store.deviceById(n.device)].filter(Boolean)
        : store.devicesForTopic(n.topic);
    const id = randomUUID();
    const sentAt = Date.now();
    let failed = 0;
    const removed = [];
    for (let i = 0; i < devices.length; i += 500) {
        const batch = devices.slice(i, i + 500);
        const started = Date.now();
        const result = await send(batch.map(d => buildMessage(n, d, id, sentAt)));
        result.responses.forEach((r, j) => {
            if (r.success) return;
            failed++;
            const code = r.error?.code;
            if (DEAD_TOKEN_ERRORS.has(code)) {
                store.removeDevice(batch[j].id);
                removed.push(batch[j].name);
            } else {
                console.error(`push to device ${batch[j].id} (${batch[j].name}) failed: ${code ?? ""} ${r.error?.message ?? ""}`);
            }
        });
        console.log(`push ${id} topic=${n.topic} batch=${batch.length} fcm=${Date.now() - started}ms`);
    }
    if (removed.length) console.log(`removed ${removed.length} expired device(s): ${removed.join(", ")}`);
    store.addMessage({id, topic: n.topic, title: n.title, body: n.body, url: n.url, sentAt, recipients: devices.length - failed, failed});
    return {success: true, id, sent: devices.length - failed, failed, removed: removed.length};
}
