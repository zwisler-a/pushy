import {api, type Device} from "../service/api.ts";
import type {Me} from "../App.tsx";
import {formatLatency, latencyClass, timeAgo} from "./format.ts";

interface Props {
    devices: Device[];
    me?: Me;
    run: (action: () => Promise<unknown>) => Promise<void>;
    onChange: () => void;
}

export function Devices({devices, me, run, onChange}: Props) {
    const remove = (d: Device) => {
        if (!confirm(`Remove "${d.name}"? It stops receiving notifications until it registers again.`)) return;
        run(async () => {
            await api.removeDevice(d.id);
            onChange();
        });
    };

    return (
        <section className="card">
            <h2>All devices</h2>
            {devices.length === 0 && <p className="muted">No devices registered.</p>}
            <ul className="list">
                {devices.map(d => (
                    <li key={d.id}>
                        <div className="grow">
                            <div>
                                <b>{d.name}</b>
                                <span className="pill">{d.type === "android" ? "app" : "browser"}</span>
                                {me?.id === d.id && <span className="pill">this device</span>}
                            </div>
                            <div className="muted small">{d.topics.join(", ") || "no topics"}</div>
                        </div>
                        <div className="right small">
                            <div className="muted">last delivery {timeAgo(d.last_delivery_at)}</div>
                            {d.last_latency_ms != null &&
                                <span className={`pill ${latencyClass(d.last_latency_ms)}`}>{formatLatency(d.last_latency_ms)}</span>}
                        </div>
                        <button className="icon" aria-label={`Remove ${d.name}`} onClick={() => remove(d)}>×</button>
                    </li>
                ))}
            </ul>
        </section>
    );
}
