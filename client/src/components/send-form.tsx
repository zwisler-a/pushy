import {useState, type FormEvent} from "react";
import {api, PRIORITIES, type Priority, SYMBOLS} from "../service/api.ts";
import type {Me} from "../App.tsx";

interface Props {
    topics: string[];
    me?: Me;
    run: (action: () => Promise<unknown>) => Promise<void>;
    onSent: () => void;
}

export function SendForm({topics, run, onSent}: Props) {
    const [result, setResult] = useState<string | undefined>();
    const [advanced, setAdvanced] = useState(false);

    const send = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
        run(async () => {
            const r = await api.notify({
                topic: f.topic || "/",
                title: f.title || undefined,
                body: f.body,
                url: f.url || undefined,
                imageUrl: f.imageUrl || undefined,
                iconUrl: f.iconUrl || undefined,
                priority: (f.priority || undefined) as Priority | undefined,
                symbol: f.symbol || undefined,
            });
            setResult(r.sent === 0 && r.failed === 0
                ? "Nobody is subscribed to this topic."
                : `Sent to ${r.sent} device${r.sent === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed` : ""}${r.removed ? ` (${r.removed} expired removed)` : ""}.`);
            form.querySelector<HTMLInputElement>("[name=body]")!.value = "";
            onSent();
        });
    };

    return (
        <section className="card">
            <h2>Send</h2>
            <form className="stack" onSubmit={send}>
                <div className="grid2">
                    <label>Topic
                        <input name="topic" list="send-topics" defaultValue="/" required/>
                        <datalist id="send-topics">{topics.map(t => <option key={t} value={t}/>)}</datalist>
                    </label>
                    <label>Title
                        <input name="title" placeholder="Notification"/>
                    </label>
                </div>
                <label>Message
                    <textarea name="body" rows={2} required/>
                </label>
                {advanced && (
                    <>
                        <label>Link (opened on tap)
                            <input name="url" type="url" placeholder="https://…" pattern="https://.*"/>
                        </label>
                        <div className="grid2">
                            <label>Priority
                                <select name="priority" defaultValue="default">
                                    {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </label>
                            <label>Icon (Android app)
                                <select name="symbol" defaultValue="">
                                    <option value="">bell</option>
                                    {SYMBOLS.filter(s => s !== "bell").map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </label>
                        </div>
                        <div className="grid2">
                            <label>Image URL<input name="imageUrl" type="url"/></label>
                            <label>Icon URL<input name="iconUrl" type="url"/></label>
                        </div>
                    </>
                )}
                <div className="row">
                    <button type="button" className="link" onClick={() => setAdvanced(a => !a)}>
                        {advanced ? "Fewer options" : "More options"}
                    </button>
                    <span className="muted small grow">{result}</span>
                    <button className="primary">Send</button>
                </div>
            </form>
        </section>
    );
}
