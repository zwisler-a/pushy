import type {Message} from "../service/api.ts";
import {formatLatency, latencyClass, timeAgo} from "./format.ts";

export function History({messages, onRefresh}: { messages: Message[]; onRefresh: () => void }) {
    return (
        <section className="card">
            <div className="row">
                <h2>Recent notifications</h2>
                <button className="link" onClick={onRefresh}>Refresh</button>
            </div>
            {messages.length === 0 && <p className="muted">Nothing sent yet.</p>}
            <ul className="list">
                {messages.map(m => (
                    <li key={m.id}>
                        <div className="grow">
                            <div><b>{m.title}</b> <span className="muted small">{m.topic}</span></div>
                            <div className="muted small clamp">{m.body}</div>
                        </div>
                        <div className="right small">
                            <div className="muted">{timeAgo(m.sent_at)}</div>
                            <div title="Devices that confirmed delivery / devices sent to">
                                {m.delivered}/{m.recipients} delivered
                                {m.failed > 0 && <span className="pill bad">{m.failed} failed</span>}
                                {m.max_latency_ms != null &&
                                    <span className={`pill ${latencyClass(m.max_latency_ms)}`}>{formatLatency(m.max_latency_ms)}</span>}
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
