// Small typed client for the pushy REST API.

export interface Device {
    id: number;
    name: string;
    type: "web" | "android";
    created_at: number | null;
    last_delivery_at: number | null;
    last_latency_ms: number | null;
    topics: string[];
}

export interface Message {
    id: string;
    topic: string;
    title: string;
    body: string;
    url: string | null;
    sent_at: number;
    recipients: number;
    failed: number;
    delivered: number;
    avg_latency_ms: number | null;
    max_latency_ms: number | null;
}

export interface Notification {
    topic?: string;
    title?: string;
    body?: string;
    url?: string;
    imageUrl?: string;
    iconUrl?: string;
    priority?: Priority;
    symbol?: string;
    color?: string;
    device?: number;
}

export const PRIORITIES = ["min", "low", "default", "high", "urgent"] as const;
export type Priority = typeof PRIORITIES[number];

// Small icons the Android app knows (android/app/src/main/java/dev/zwisler/pushy/Symbols.kt).
export const SYMBOLS = [
    "bell", "check", "warning", "error", "question", "info", "alarm", "calendar", "chart", "robot", "server",
    "backup", "cloud", "sync", "download", "rocket", "build", "bolt", "shield", "lock", "home", "door",
    "thermostat", "water", "mail", "person", "heart", "fitness", "package", "cart", "car", "cake",
];

// Signed release APK, published by the build workflow.
export const ANDROID_APK_URL = "https://github.com/zwisler-a/pushy/releases/download/android/pushy.apk";

export interface SendResult {
    id: string;
    sent: number;
    failed: number;
    removed: number;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(path, {
        method,
        headers: body === undefined ? undefined : {"Content-Type": "application/json"},
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `${res.status} ${res.statusText}`);
    return data as T;
}

export const api = {
    register: (token: string, name: string, replaces?: string) =>
        request<{ id: number; name: string }>("POST", "/api/register", {token, name, replaces}),
    unregister: (token: string) => request("POST", "/api/unregister", {token}),
    subscriptions: (token: string) =>
        request<{ topic: string }[]>("GET", `/api/subscriptions?token=${encodeURIComponent(token)}`).then(s => s.map(x => x.topic)),
    subscribe: (token: string, topic: string) => request("POST", "/api/subscribe", {token, topic}),
    unsubscribe: (token: string, topic: string) => request("POST", "/api/unsubscribe", {token, topic}),
    notify: (n: Notification) => request<SendResult>("POST", "/api/admin/notify", n),
    devices: () => request<Device[]>("GET", "/api/admin/devices"),
    removeDevice: (id: number) => request("DELETE", `/api/admin/device/${id}`),
    topics: () => request<string[]>("GET", "/api/admin/topics"),
    messages: () => request<Message[]>("GET", "/api/admin/messages"),
    pairing: () => request<{ code: string; expiresAt: number }>("POST", "/api/admin/pairing"),
};
