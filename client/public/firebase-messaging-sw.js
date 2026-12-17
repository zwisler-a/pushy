// Pushy service worker. Kept at the URL the Firebase SDK registers by default
// (/firebase-messaging-sw.js, scope /firebase-cloud-messaging-push-scope), so existing
// device tokens stay valid when this file changes. It needs no Firebase code: FCM delivers
// standard Web Push events with a JSON payload {notification, data, fcmOptions, ...}.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = {notification: {body: event.data?.text()}};
    }
    // pushy >= 2 sends webpush.notification (metadata in notification.data); 1.x sent notification only.
    const n = payload.notification ?? {};
    const meta = n.data ?? payload.data ?? {};
    const url = payload.fcmOptions?.link ?? n.click_action ?? meta.url ?? "/";
    const title = n.title ?? meta.title ?? "Pushy";
    const options = {
        body: n.body ?? meta.body ?? "",
        icon: n.icon ?? "/icon-192.png",
        badge: n.badge ?? "/badge-72.png",
        image: n.image,
        tag: n.tag,
        renotify: Boolean(n.tag && n.renotify),
        timestamp: n.timestamp ?? Date.now(),
        data: {...meta, url},
    };

    const tasks = [self.registration.showNotification(title, options)];
    if (meta.id && meta.deviceId) {
        // Delivery receipt: lets the app show how long each push took to arrive.
        tasks.push(fetch("/api/receipt", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({id: meta.id, deviceId: meta.deviceId}),
        }).catch(() => undefined));
    }
    tasks.push(self.clients.matchAll({type: "window"}).then(clients => {
        for (const client of clients) client.postMessage({type: "pushy:received", title, body: options.body, topic: meta.topic});
    }));
    event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", event => {
    event.notification.close();
    const target = new URL(event.notification.data?.url ?? "/", self.location.origin).href;
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({type: "window", includeUncontrolled: true});
        const open = windows.find(w => w.url === target);
        if (open) return open.focus();
        return self.clients.openWindow(target);
    })());
});
