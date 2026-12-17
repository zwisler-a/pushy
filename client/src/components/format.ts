export function formatLatency(ms: number | null | undefined): string {
    if (ms == null) return "–";
    if (ms < 1000) return `${ms} ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
    if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
    return `${(ms / 3_600_000).toFixed(1)} h`;
}

export function timeAgo(ts: number | null | undefined): string {
    if (!ts) return "never";
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(ts).toLocaleDateString();
}

// Latency class for colouring: fast < 5 s, slow < 1 min, late above.
export function latencyClass(ms: number | null | undefined): string {
    if (ms == null) return "";
    return ms < 5000 ? "ok" : ms < 60000 ? "warn" : "bad";
}
