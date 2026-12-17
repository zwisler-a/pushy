import express from "express";
import {createHash, randomBytes} from "node:crypto";
import {join} from "node:path";
import {httpError, parseNotification, renderTemplate, sendNotification} from "./push.js";

const MAX_TOPIC = 255;

function requireField(value, name) {
    if (value == null || value === "") throw httpError(400, `${name} required`);
    return value;
}

function cleanTopic(topic) {
    topic = String(requireField(topic, "topic")).trim();
    if (!topic || topic.length > MAX_TOPIC) throw httpError(400, "invalid topic");
    return topic;
}

const PAIRING_TTL_MS = 10 * 60 * 1000;
const sha256 = value => createHash("sha256").update(value).digest("hex");

/**
 * @param androidFirebase Firebase options for the native app ({projectId, appId, apiKey, senderId});
 *        without them pairing an Android device is refused.
 */
export function createApp({store, send, androidFirebase, publicDir = join(import.meta.dirname, "public")}) {
    const app = express();
    app.disable("x-powered-by");
    app.use((req, res, next) => {
        const started = Date.now();
        res.on("finish", () => {
            const path = req.originalUrl.split("?")[0];
            if (path.startsWith("/api/") && path !== "/api/health") console.log(`${req.method} ${path} ${res.statusCode} ${Date.now() - started}ms`);
        });
        next();
    });
    app.use(express.json({limit: "100kb"}));
    app.use(express.urlencoded({extended: false}));
    app.use(express.text({type: "text/*", limit: "100kb"}));

    const fields = req => ({...req.query, ...(req.body && typeof req.body === "object" ? req.body : {})});
    const textBody = req => (typeof req.body === "string" ? req.body.trim() : undefined);
    const device = token => {
        const d = store.deviceByToken(String(requireField(token, "token")));
        if (!d) throw httpError(404, "Unknown device, please register first");
        return d;
    };

    const api = express.Router();

    // --- native app endpoints (/api/device/*): reachable without the proxy login, so every call
    // except /pair authenticates with the device secret that pairing returned ---
    const pairings = new Map(); // sha256(code) -> expiry; in memory, a restart only invalidates open codes
    const deviceApi = express.Router();
    deviceApi.post("/pair", (req, res) => {
        if (!androidFirebase) throw httpError(503, "Android app is not configured on this server (FCM_ANDROID_APP_ID, FCM_ANDROID_API_KEY)");
        const key = sha256(String(requireField(req.body?.code, "code")));
        const expires = pairings.get(key);
        pairings.delete(key);
        if (!expires || expires < Date.now()) throw httpError(403, "Pairing code is invalid or expired, create a new one");
        const secret = randomBytes(32).toString("base64url");
        const d = store.createNativeDevice("android", String(req.body?.name || "Android").slice(0, 100), sha256(secret));
        console.log(`paired android device ${d.id} (${d.name})`);
        res.send({id: d.id, name: d.name, secret, firebase: androidFirebase});
    });
    deviceApi.use((req, res, next) => {
        const auth = req.get("authorization") ?? "";
        const d = auth.startsWith("Bearer ") ? store.deviceBySecretHash(sha256(auth.slice(7).trim())) : undefined;
        if (!d) throw httpError(401, "Unknown device, pair it again");
        req.device = d;
        next();
    });
    const me = req => {
        const d = store.deviceById(req.device.id);
        return {
            id: d.id, name: d.name, type: d.type, last_delivery_at: d.last_delivery_at, last_latency_ms: d.last_latency_ms,
            topics: store.subscriptions(d.id).map(s => s.topic),
        };
    };
    deviceApi.get("/me", (req, res) => res.send(me(req)));
    deviceApi.put("/me", (req, res) => {
        const name = String(requireField(req.body?.name, "name")).trim().slice(0, 100);
        if (!name) throw httpError(400, "name required");
        store.renameDevice(req.device.id, name);
        res.send(me(req));
    });
    deviceApi.delete("/me", (req, res) => {
        store.removeDevice(req.device.id);
        res.send({success: true});
    });
    // The app's Firebase Installation ID (sent again whenever Firebase reports a new one).
    deviceApi.put("/token", (req, res) => {
        store.setToken(req.device.id, String(requireField(req.body?.token, "token")));
        res.send({success: true});
    });
    deviceApi.post("/subscribe", (req, res) => {
        store.subscribe(req.device.id, cleanTopic(req.body?.topic));
        res.send(me(req));
    });
    deviceApi.post("/unsubscribe", (req, res) => {
        store.unsubscribe(req.device.id, cleanTopic(req.body?.topic));
        res.send(me(req));
    });
    deviceApi.get("/topics", (req, res) => res.send(store.topics()));
    deviceApi.post("/receipt", (req, res) => {
        const latency = store.addReceipt(String(req.body?.id ?? ""), req.device.id);
        if (latency !== undefined) console.log(`receipt ${req.body.id} device=${req.device.id} latency=${latency}ms`);
        res.send({success: true, latency});
    });
    deviceApi.post("/test", async (req, res) => {
        if (!req.device.token) throw httpError(409, "No push token yet; open the app once more");
        res.send(await sendNotification(store, send, parseNotification({
            device: req.device.id, title: "Pushy test", body: `Sent at ${new Date().toLocaleTimeString("de-DE")}`,
            priority: "high", symbol: "check", topic: "/pushy/test",
        })));
    });
    api.use("/device", deviceApi);

    api.get("/health", (req, res) => res.send({ok: true}));

    // --- device endpoints, used by the web app ---
    api.post("/register", (req, res) => {
        const {token, name, replaces} = req.body ?? {};
        const d = store.registerDevice(String(requireField(token, "token")), name ? String(name).slice(0, 100) : undefined, replaces);
        res.send({success: true, id: d.id, name: d.name});
    });
    api.post("/unregister", (req, res) => {
        store.removeDevice(device(req.body?.token).id);
        res.send({success: true});
    });
    api.get("/subscriptions", (req, res) => res.send(store.subscriptions(device(req.query.token).id)));
    api.post("/subscribe", (req, res) => {
        store.subscribe(device(req.body?.token).id, cleanTopic(req.body?.topic));
        res.send({success: true});
    });
    api.post("/unsubscribe", (req, res) => {
        store.unsubscribe(device(req.body?.token).id, cleanTopic(req.body?.topic));
        res.send({success: true});
    });
    // Delivery receipt from the service worker: time from sending to the notification being shown.
    api.post("/receipt", (req, res) => {
        const latency = store.addReceipt(String(req.body?.id ?? ""), Number(req.body?.deviceId));
        if (latency !== undefined) console.log(`receipt ${req.body.id} device=${req.body.deviceId} latency=${latency}ms`);
        res.send({success: true, latency});
    });

    // --- admin endpoints: sending and overview ---
    const admin = express.Router();
    // POST /api/admin/notify  (JSON, form or query fields; a text/plain body is the message)
    admin.post("/notify", async (req, res) => {
        res.send(await sendNotification(store, send, parseNotification(fields(req), textBody(req))));
    });
    // Like /notify, but title/body are templates filled from the request body: "Door ${sensor.name} opened".
    admin.post("/notify-template", async (req, res) => {
        const f = fields(req);
        const n = parseNotification({
            ...f,
            title: renderTemplate(f.titleTemplate ?? f.title ?? "Notification", f),
            body: renderTemplate(f.bodyTemplate ?? f.body ?? "", f),
            // Rendered before validation, so the result must still start with https://
            url: f.urlTemplate != null ? renderTemplate(f.urlTemplate, f) : f.url,
        });
        res.send(await sendNotification(store, send, n));
    });
    // One-time code for pairing the Android app; the web app turns it into a pushy://pair link / QR code.
    admin.post("/pairing", (req, res) => {
        if (!androidFirebase) throw httpError(503, "Android app is not configured on this server (FCM_ANDROID_APP_ID, FCM_ANDROID_API_KEY)");
        const now = Date.now();
        for (const [key, expires] of pairings) if (expires < now) pairings.delete(key);
        const code = randomBytes(16).toString("base64url");
        pairings.set(sha256(code), now + PAIRING_TTL_MS);
        res.send({code, expiresAt: now + PAIRING_TTL_MS});
    });
    admin.get("/devices", (req, res) => res.send(store.listDevices()));
    admin.get("/device/:id", (req, res) => {
        const d = store.deviceById(Number(req.params.id));
        if (!d) throw httpError(404, "Unknown device");
        res.send(d);
    });
    admin.delete("/device/:id", (req, res) => {
        if (!store.removeDevice(Number(req.params.id))) throw httpError(404, "Unknown device");
        res.send({success: true});
    });
    admin.get("/subscriptions", (req, res) => res.send(store.allSubscriptions()));
    admin.get("/topics", (req, res) => res.send(store.topics()));
    admin.get("/messages", (req, res) => res.send(store.recentMessages(Math.min(Number(req.query.limit) || 20, 200))));

    app.use("/api/admin", admin);
    app.use("/api", api);
    app.use("/api", (req, res) => res.status(404).send({error: "Not found"}));

    app.use(express.static(publicDir, {
        setHeaders(res, path) {
            // The service worker and the app shell must never be served stale; hashed assets forever.
            if (/(firebase-messaging-sw\.js|index\.html|manifest\.webmanifest)$/.test(path)) res.setHeader("Cache-Control", "no-cache");
            else if (path.includes(join(publicDir, "assets"))) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        },
    }));
    app.use((req, res) => res.status(404).send("Not found"));

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        const status = err.status ?? err.statusCode ?? 500;
        if (status >= 500) console.error(err);
        res.status(status).send({error: status < 500 || err.expose ? err.message : "Internal error"});
    });
    return app;
}
