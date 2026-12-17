import {test} from "node:test";
import assert from "node:assert/strict";
import {createApp} from "../app.js";
import {openDb} from "../db.js";
import {buildMessage, renderTemplate} from "../push.js";

const FIREBASE = {projectId: "p", appId: "1:123:android:abc", apiKey: "k", senderId: "123"};

async function setup({fail = {}, androidFirebase = FIREBASE} = {}) {
    const store = openDb(":memory:");
    const sent = [];
    const send = async messages => {
        sent.push(...messages);
        return {responses: messages.map(m => (fail[m.token ?? m.fid] ? {success: false, error: {code: fail[m.token ?? m.fid], message: "x"}} : {success: true}))};
    };
    const server = createApp({store, send, androidFirebase}).listen(0);
    server.unref(); // a failing assertion must not keep the test process alive
    await new Promise(r => server.once("listening", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, body, type = "application/json", headers = {}) => {
        const res = await fetch(base + path, {
            method,
            headers: {...(body === undefined ? {} : {"Content-Type": type}), ...headers},
            body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
        });
        return {status: res.status, body: await res.json()};
    };
    return {store, sent, call, close: () => {
        server.close();
        server.closeAllConnections();
    }};
}

test("register subscribes to / and renames on re-register", async () => {
    const t = await setup();
    const a = await t.call("POST", "/api/register", {token: "tok-a", name: "Phone"});
    assert.equal(a.status, 200);
    assert.deepEqual((await t.call("GET", "/api/subscriptions?token=tok-a")).body.map(s => s.topic), ["/"]);
    const b = await t.call("POST", "/api/register", {token: "tok-a", name: "Pixel"});
    assert.equal(b.body.id, a.body.id);
    assert.equal(b.body.name, "Pixel");
    t.close();
});

test("rotated token keeps the device and its topics", async () => {
    const t = await setup();
    const a = await t.call("POST", "/api/register", {token: "old", name: "Phone"});
    await t.call("POST", "/api/subscribe", {token: "old", topic: "home/*"});
    const b = await t.call("POST", "/api/register", {token: "new", replaces: "old"});
    assert.equal(b.body.id, a.body.id);
    assert.deepEqual((await t.call("GET", "/api/subscriptions?token=new")).body.map(s => s.topic), ["/", "home/*"]);
    t.close();
});

test("notify reaches wildcard subscribers once and removes dead tokens", async () => {
    const t = await setup({fail: {"tok-dead": "messaging/registration-token-not-registered"}});
    await t.call("POST", "/api/register", {token: "tok-a", name: "A"});
    await t.call("POST", "/api/register", {token: "tok-b", name: "B"});
    await t.call("POST", "/api/register", {token: "tok-dead", name: "Dead"});
    for (const topic of ["home/*", "home/door"]) await t.call("POST", "/api/subscribe", {token: "tok-a", topic});
    await t.call("POST", "/api/subscribe", {token: "tok-dead", topic: "*"});

    const r = await t.call("POST", "/api/admin/notify", {topic: "home/door", title: "Door", body: "open", url: "https://example.com"});
    assert.deepEqual({sent: r.body.sent, failed: r.body.failed, removed: r.body.removed}, {sent: 1, failed: 1, removed: 1});
    assert.deepEqual(t.sent.map(m => m.token).sort(), ["tok-a", "tok-dead"]);
    const m = t.sent.find(x => x.token === "tok-a");
    assert.equal(m.webpush.headers.Urgency, "high");
    assert.equal(m.webpush.fcmOptions.link, "https://example.com");
    assert.equal(m.webpush.notification.title, "Door");
    assert.equal(m.webpush.notification.data.id, r.body.id);
    assert.equal((await t.call("GET", "/api/admin/devices")).body.length, 2);
    t.close();
});

test("plain text body and query params", async () => {
    const t = await setup();
    await t.call("POST", "/api/register", {token: "tok-a", name: "A"});
    const r = await t.call("POST", "/api/admin/notify?title=Backup", "Backup finished", "text/plain");
    assert.equal(r.body.sent, 1);
    assert.equal(t.sent[0].webpush.notification.body, "Backup finished");
    assert.equal(t.sent[0].webpush.notification.title, "Backup");
    t.close();
});

test("notify-template substitutes values and never evaluates code", async () => {
    const t = await setup();
    await t.call("POST", "/api/register", {token: "tok-a", name: "A"});
    const r = await t.call("POST", "/api/admin/notify-template", {
        titleTemplate: "${sensor.name} ${state}",
        bodyTemplate: "${process.exit(1)} ${missing}!",
        sensor: {name: "Door"}, state: "open",
    });
    assert.equal(r.status, 200);
    assert.equal(t.sent[0].webpush.notification.title, "Door open");
    assert.equal(t.sent[0].webpush.notification.body, "${process.exit(1)} !");
    t.close();
});

test("notify-template: templates in the query, webhook payload as JSON body (Forgejo)", async () => {
    const t = await setup();
    await t.call("POST", "/api/register", {token: "tok-a", name: "A"});
    const q = new URLSearchParams({
        titleTemplate: "${repository.full_name}",
        bodyTemplate: "${sender.login} ${action}: ${pull_request.title}${issue.title}",
        urlTemplate: "${pull_request.html_url}${issue.html_url}",
    });
    const r = await t.call("POST", `/api/admin/notify-template?${q}`, {
        action: "opened",
        sender: {login: "Hermes-bot"},
        repository: {full_name: "zwisler/homelab-nas"},
        pull_request: {title: "Add Vikunja", html_url: "https://git.example.com/zwisler/homelab-nas/pulls/40"},
    });
    assert.equal(r.status, 200);
    const n = t.sent[0].webpush.notification;
    assert.equal(n.title, "zwisler/homelab-nas");
    assert.equal(n.body, "Hermes-bot opened: Add Vikunja");
    assert.equal(n.data.url, "https://git.example.com/zwisler/homelab-nas/pulls/40");
    assert.equal(t.sent[0].webpush.fcmOptions.link, "https://git.example.com/zwisler/homelab-nas/pulls/40");
    // The rendered url is validated like a plain one
    const bad = await t.call("POST", "/api/admin/notify-template", {urlTemplate: "${u}", u: "javascript:alert(1)"});
    assert.equal(bad.status, 400);
    t.close();
});

test("receipts record latency per message and device", async () => {
    const t = await setup();
    const d = await t.call("POST", "/api/register", {token: "tok-a", name: "A"});
    const r = await t.call("POST", "/api/admin/notify", {title: "x"});
    const rec = await t.call("POST", "/api/receipt", {id: r.body.id, deviceId: d.body.id});
    assert.equal(typeof rec.body.latency, "number");
    const [msg] = (await t.call("GET", "/api/admin/messages")).body;
    assert.equal(msg.delivered, 1);
    assert.equal(msg.recipients, 1);
    assert.equal((await t.call("POST", "/api/receipt", {id: "nope", deviceId: d.body.id})).body.latency, undefined);
    t.close();
});

test("validation errors are 4xx JSON", async () => {
    const t = await setup();
    assert.equal((await t.call("POST", "/api/subscribe", {token: "x", topic: "a"})).status, 404);
    assert.equal((await t.call("POST", "/api/register", {})).status, 400);
    assert.equal((await t.call("POST", "/api/admin/notify", {url: "javascript:alert(1)"})).status, 400);
    assert.equal((await t.call("GET", "/api/nothing")).status, 404);
    t.close();
});

test("renderTemplate and buildMessage", () => {
    assert.equal(renderTemplate("${a.b} ${c}", {a: {b: 1}, c: {d: 2}}), '1 {"d":2}');
    const m = buildMessage({title: "t", body: "b", topic: "/", ttl: 60, urgency: "high"}, {id: 3, token: "x"}, "id1", 5);
    assert.equal(m.webpush.headers.TTL, "60");
    assert.equal(m.webpush.fcmOptions, undefined);
    assert.ok(!("image" in m.webpush.notification));
});

test("migrates a database created by pushy 1.x", async () => {
    const {DatabaseSync} = await import("node:sqlite");
    const {mkdtempSync} = await import("node:fs");
    const {tmpdir} = await import("node:os");
    const file = `${mkdtempSync(`${tmpdir()}/pushy-`)}/db.sql`;
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE device (id INTEGER PRIMARY KEY AUTOINCREMENT, name varchar(255) NOT NULL, token text, UNIQUE(token));
              CREATE TABLE subscription (device_id INTEGER, topic varchar(255), PRIMARY KEY (device_id, topic)
                FOREIGN KEY (device_id) REFERENCES device(id));
              INSERT INTO device (name, token) VALUES ('test', 'tok-old');
              INSERT INTO subscription VALUES (1, '/'), (1, 'alerts');`);
    old.close();
    const store = openDb(file);
    assert.deepEqual(store.devicesForTopic("alerts").map(d => d.token), ["tok-old"]);
    assert.equal(store.listDevices()[0].last_latency_ms, null);
    store.close();
});

async function pairAndroid(t, name = "Pixel") {
    const {body: {code}} = await t.call("POST", "/api/admin/pairing");
    const paired = await t.call("POST", "/api/device/pair", {code, name});
    assert.equal(paired.status, 200);
    const auth = {Authorization: `Bearer ${paired.body.secret}`};
    const dev = (method, path, body) => t.call(method, `/api/device${path}`, body, "application/json", auth);
    return {...paired.body, dev};
}

test("android pairing: one-time code, firebase options, secret auth", async () => {
    const t = await setup();
    const {body: {code}} = await t.call("POST", "/api/admin/pairing");
    const p = await t.call("POST", "/api/device/pair", {code, name: "Pixel"});
    assert.equal(p.status, 200);
    assert.deepEqual(p.body.firebase, FIREBASE);
    assert.ok(p.body.secret.length >= 40);
    assert.equal((await t.call("POST", "/api/device/pair", {code, name: "again"})).status, 403, "code is single use");
    assert.equal((await t.call("POST", "/api/device/pair", {code: "guess"})).status, 403);
    assert.equal((await t.call("GET", "/api/device/me")).status, 401);
    assert.equal((await t.call("GET", "/api/device/me", undefined, "application/json", {Authorization: "Bearer nope"})).status, 401);
    const auth = {Authorization: `Bearer ${p.body.secret}`};
    const me = await t.call("GET", "/api/device/me", undefined, "application/json", auth);
    assert.deepEqual({name: me.body.name, type: me.body.type, topics: me.body.topics}, {name: "Pixel", type: "android", topics: ["/"]});
    assert.ok(!("secret_hash" in me.body));
    assert.ok(!JSON.stringify(await t.call("GET", "/api/admin/devices")).includes("secret"), "admin list never shows secrets");
    t.close();
});

test("android pairing is refused without firebase options", async () => {
    const t = await setup({androidFirebase: null});
    assert.equal((await t.call("POST", "/api/admin/pairing")).status, 503);
    assert.equal((await t.call("POST", "/api/device/pair", {code: "x"})).status, 503);
    t.close();
});

test("android device: token, topics, data-only high priority message, receipt", async () => {
    const t = await setup();
    const a = await pairAndroid(t);
    // no token yet: not a recipient
    assert.equal((await t.call("POST", "/api/admin/notify", {title: "x"})).body.sent, 0);
    assert.equal((await a.dev("PUT", "/token", {token: "fcm-a"})).status, 200);
    assert.deepEqual((await a.dev("POST", "/subscribe", {topic: "/hermes/*"})).body.topics, ["/", "/hermes/*"]);
    assert.equal((await a.dev("PUT", "/me", {name: "Phone"})).body.name, "Phone");

    const r = await t.call("POST", "/api/admin/notify", {topic: "/hermes/alert", title: "Deploy", body: "failed", priority: "high", symbol: "warning", color: "#d64545", tag: "deploy"});
    assert.equal(r.body.sent, 1);
    const m = t.sent.at(-1);
    assert.equal(m.fid, "fcm-a", "android devices are addressed by their FID");
    assert.equal(m.token, undefined);
    assert.equal(m.webpush, undefined);
    assert.equal(m.notification, undefined, "data-only, so the app always builds the notification");
    assert.equal(m.android.priority, "high");
    assert.equal(m.android.ttl, 86400 * 1000);
    assert.equal(m.android.collapseKey, "deploy");
    assert.equal(m.data.symbol, "warning");
    assert.equal(m.data.id, r.body.id);
    for (const v of Object.values(m.data)) assert.equal(typeof v, "string", "FCM data values must be strings");

    const low = await t.call("POST", "/api/admin/notify", {topic: "/hermes/report", title: "Weekly", priority: "low"});
    assert.equal(t.sent.at(-1).android.priority, "normal");
    assert.equal(typeof (await a.dev("POST", "/receipt", {id: low.body.id})).body.latency, "number");
    assert.equal((await t.call("GET", "/api/admin/messages")).body[0].delivered, 1);

    assert.equal((await a.dev("POST", "/test")).body.sent, 1);
    assert.equal(t.sent.at(-1).data.title, "Pushy test");
    assert.equal((await a.dev("DELETE", "/me")).status, 200);
    assert.equal((await a.dev("GET", "/me")).status, 401);
    t.close();
});

test("pairing the same phone again replaces the old device", async () => {
    const t = await setup();
    const a = await pairAndroid(t, "old");
    await a.dev("PUT", "/token", {token: "same-fcm"});
    const b = await pairAndroid(t, "new");
    await b.dev("PUT", "/token", {token: "same-fcm"});
    assert.deepEqual((await t.call("GET", "/api/admin/devices")).body.map(d => d.name), ["new"]);
    t.close();
});

test("priority, symbol and color are validated; web urgency follows priority", async () => {
    const t = await setup();
    await t.call("POST", "/api/register", {token: "web", name: "Mac"});
    assert.equal((await t.call("POST", "/api/admin/notify", {priority: "loud"})).status, 400);
    assert.equal((await t.call("POST", "/api/admin/notify", {symbol: "../x"})).status, 400);
    assert.equal((await t.call("POST", "/api/admin/notify", {color: "red"})).status, 400);
    await t.call("POST", "/api/admin/notify", {title: "x", priority: "low"});
    assert.equal(t.sent.at(-1).webpush.headers.Urgency, "normal");
    await t.call("POST", "/api/admin/notify", {title: "x"});
    assert.equal(t.sent.at(-1).webpush.headers.Urgency, "high");
    t.close();
});

test("template fallback: first non-empty alternative (Forgejo comment on a PR has issue and pull_request)", async () => {
    assert.equal(renderTemplate("${a|b}", {b: "B"}), "B");
    assert.equal(renderTemplate("${a | b}", {a: "A", b: "B"}), "A");
    assert.equal(renderTemplate("${a|b}", {a: "", b: 0}), "0");
    assert.equal(renderTemplate("${x|y}!", {}), "!");

    const t = await setup();
    await t.call("POST", "/api/register", {token: "tok", name: "A"});
    await t.call("POST", "/api/subscribe", {token: "tok", topic: "*"});
    const q = new URLSearchParams({
        topic: "/forgejo",
        titleTemplate: "${repository.full_name}",
        bodyTemplate: "${sender.login} ${action} #${number|issue.number}: ${pull_request.title|issue.title}",
        urlTemplate: "${comment.html_url|pull_request.html_url|issue.html_url}",
        symbol: "build",
    });
    const comment = {
        action: "created", is_pull: true,
        issue: {number: 7, title: "Android app", html_url: "https://git.example/zwisler/pushy/issues/7"},
        pull_request: {number: 7, title: "Android app", html_url: "https://git.example/zwisler/pushy/pulls/7"},
        comment: {body: "LGTM", html_url: "https://git.example/zwisler/pushy/pulls/7#issuecomment-1"},
        repository: {full_name: "zwisler/pushy"}, sender: {login: "zwisler"},
    };
    await t.call("POST", `/api/admin/notify-template?${q}`, comment);
    let n = t.sent.at(-1).webpush.notification;
    assert.equal(n.title, "zwisler/pushy");
    assert.equal(n.body, "zwisler created #7: Android app");
    assert.equal(t.sent.at(-1).webpush.fcmOptions.link, "https://git.example/zwisler/pushy/pulls/7#issuecomment-1");

    const opened = {action: "opened", number: 8, pull_request: {title: "Fix", html_url: "https://git.example/zwisler/pushy/pulls/8"},
        repository: {full_name: "zwisler/pushy"}, sender: {login: "bot"}};
    await t.call("POST", `/api/admin/notify-template?${q}`, opened);
    n = t.sent.at(-1).webpush.notification;
    assert.equal(n.body, "bot opened #8: Fix");
    assert.equal(t.sent.at(-1).webpush.fcmOptions.link, "https://git.example/zwisler/pushy/pulls/8");
    t.close();
});
