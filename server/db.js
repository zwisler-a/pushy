// SQLite storage (node:sqlite, no native dependency).
// Schema is compatible with the old sqlite3 version: existing data/db.sql files are migrated in place.
import {DatabaseSync} from "node:sqlite";
import {mkdirSync} from "node:fs";
import {dirname} from "node:path";

const MESSAGE_HISTORY = 200;

export function openDb(file = process.env.DB_FILE ?? "./data/db.sql") {
    if (file !== ":memory:") mkdirSync(dirname(file), {recursive: true});
    const db = new DatabaseSync(file);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS device (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name varchar(255) NOT NULL,
            token text,
            UNIQUE(token)
        );
        CREATE TABLE IF NOT EXISTS subscription (
            device_id INTEGER,
            topic varchar(255),
            PRIMARY KEY (device_id, topic),
            FOREIGN KEY (device_id) REFERENCES device(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS message (
            id TEXT PRIMARY KEY,
            topic TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            url TEXT,
            sent_at INTEGER NOT NULL,
            recipients INTEGER NOT NULL DEFAULT 0,
            failed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS receipt (
            message_id TEXT NOT NULL,
            device_id INTEGER NOT NULL,
            latency_ms INTEGER NOT NULL,
            PRIMARY KEY (message_id, device_id),
            FOREIGN KEY (message_id) REFERENCES message(id) ON DELETE CASCADE,
            FOREIGN KEY (device_id) REFERENCES device(id) ON DELETE CASCADE
        );
    `);
    const columns = db.prepare("PRAGMA table_info(device)").all().map(c => c.name);
    // type: "web" (browser, token from the web app) or "android" (native app, authenticates with a secret)
    for (const [name, type] of [["created_at", "INTEGER"], ["last_delivery_at", "INTEGER"], ["last_latency_ms", "INTEGER"],
        ["type", "TEXT NOT NULL DEFAULT 'web'"], ["secret_hash", "TEXT"]]) {
        if (!columns.includes(name)) db.exec(`ALTER TABLE device ADD COLUMN ${name} ${type}`);
    }
    return new Store(db);
}

// Topic patterns: "*" matches anything ("home/*", "*"); other characters match literally.
function topicMatches(pattern, topic) {
    const re = new RegExp("^" + pattern.split("*").map(p => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
    return re.test(topic);
}

class Store {
    constructor(db) {
        this.db = db;
    }

    close() {
        this.db.close();
    }

    deviceByToken(token) {
        return this.db.prepare("SELECT * FROM device WHERE token = ?").get(token);
    }

    deviceById(id) {
        return this.db.prepare("SELECT * FROM device WHERE id = ?").get(id);
    }

    deviceBySecretHash(hash) {
        return this.db.prepare("SELECT * FROM device WHERE secret_hash = ?").get(hash);
    }

    // Native app device: no FCM token yet (the app sends it after pairing), authenticated by its secret.
    createNativeDevice(type, name, secretHash) {
        const {lastInsertRowid} = this.db.prepare("INSERT INTO device (name, token, created_at, type, secret_hash) VALUES (?, NULL, ?, ?, ?)")
            .run(name || "Unnamed device", Date.now(), type, secretHash);
        this.subscribe(Number(lastInsertRowid), "/");
        return this.deviceById(Number(lastInsertRowid));
    }

    setToken(id, token) {
        // The same phone paired again keeps its FCM token: drop the stale entry that still holds it.
        const other = this.deviceByToken(token);
        if (other && other.id !== id) this.removeDevice(other.id);
        this.db.prepare("UPDATE device SET token = ? WHERE id = ?").run(token, id);
    }

    renameDevice(id, name) {
        this.db.prepare("UPDATE device SET name = ? WHERE id = ?").run(name, id);
    }

    // Creates the device (subscribed to "/") or renames an existing one. Returns the device.
    registerDevice(token, name, replaces) {
        let device = this.deviceByToken(token);
        if (!device && replaces) {
            // The browser rotated its FCM token: keep id, name and topics of the old entry.
            const old = this.deviceByToken(replaces);
            if (old) {
                this.db.prepare("UPDATE device SET token = ? WHERE id = ?").run(token, old.id);
                device = this.deviceById(old.id);
            }
        }
        if (device) {
            if (name && name !== device.name) this.db.prepare("UPDATE device SET name = ? WHERE id = ?").run(name, device.id);
            return this.deviceById(device.id);
        }
        const {lastInsertRowid} = this.db.prepare("INSERT INTO device (name, token, created_at) VALUES (?, ?, ?)")
            .run(name || "Unnamed device", token, Date.now());
        this.subscribe(Number(lastInsertRowid), "/");
        return this.deviceById(Number(lastInsertRowid));
    }

    removeDevice(id) {
        this.db.prepare("DELETE FROM subscription WHERE device_id = ?").run(id);
        this.db.prepare("DELETE FROM receipt WHERE device_id = ?").run(id);
        return this.db.prepare("DELETE FROM device WHERE id = ?").run(id).changes > 0;
    }

    listDevices() {
        const devices = this.db.prepare("SELECT id, name, type, token, created_at, last_delivery_at, last_latency_ms FROM device ORDER BY name").all();
        const subs = this.db.prepare("SELECT device_id, topic FROM subscription ORDER BY topic").all();
        return devices.map(d => ({...d, topics: subs.filter(s => s.device_id === d.id).map(s => s.topic)}));
    }

    subscriptions(deviceId) {
        return this.db.prepare("SELECT * FROM subscription WHERE device_id = ? ORDER BY topic").all(deviceId);
    }

    allSubscriptions() {
        return this.db.prepare("SELECT * FROM subscription ORDER BY topic").all();
    }

    topics() {
        return this.db.prepare("SELECT DISTINCT topic FROM subscription ORDER BY topic").all().map(r => r.topic);
    }

    subscribe(deviceId, topic) {
        this.db.prepare("INSERT OR IGNORE INTO subscription (device_id, topic) VALUES (?, ?)").run(deviceId, topic);
    }

    unsubscribe(deviceId, topic) {
        this.db.prepare("DELETE FROM subscription WHERE device_id = ? AND topic = ?").run(deviceId, topic);
    }

    // Devices with a subscription pattern matching `topic`, each device once.
    devicesForTopic(topic) {
        const rows = this.db.prepare(`SELECT d.id, d.name, d.token, d.type, s.topic AS pattern
            FROM device d JOIN subscription s ON s.device_id = d.id WHERE d.token IS NOT NULL`).all();
        const seen = new Map();
        for (const row of rows) {
            if (!seen.has(row.id) && topicMatches(row.pattern, topic)) seen.set(row.id, {id: row.id, name: row.name, token: row.token, type: row.type});
        }
        return [...seen.values()];
    }

    addMessage(m) {
        this.db.prepare("INSERT INTO message (id, topic, title, body, url, sent_at, recipients, failed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(m.id, m.topic, m.title, m.body, m.url ?? null, m.sentAt, m.recipients, m.failed);
        this.db.prepare(`DELETE FROM message WHERE id NOT IN (SELECT id FROM message ORDER BY sent_at DESC LIMIT ${MESSAGE_HISTORY})`).run();
    }

    // Stores a delivery receipt sent by the service worker or the app. Returns the latency or undefined if unknown.
    addReceipt(messageId, deviceId, now = Date.now()) {
        const message = this.db.prepare("SELECT sent_at FROM message WHERE id = ?").get(messageId);
        if (!message || !this.deviceById(deviceId)) return undefined;
        const latency = Math.max(0, now - message.sent_at);
        const {changes} = this.db.prepare("INSERT OR IGNORE INTO receipt (message_id, device_id, latency_ms) VALUES (?, ?, ?)").run(messageId, deviceId, latency);
        if (changes) this.db.prepare("UPDATE device SET last_delivery_at = ?, last_latency_ms = ? WHERE id = ?").run(now, latency, deviceId);
        return latency;
    }

    recentMessages(limit = 20) {
        return this.db.prepare(`
            SELECT m.*, COUNT(r.device_id) AS delivered, CAST(AVG(r.latency_ms) AS INTEGER) AS avg_latency_ms, MAX(r.latency_ms) AS max_latency_ms
            FROM message m LEFT JOIN receipt r ON r.message_id = m.id
            GROUP BY m.id ORDER BY m.sent_at DESC LIMIT ?`).all(limit);
    }
}
