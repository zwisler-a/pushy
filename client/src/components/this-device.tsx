import {useState, type FormEvent} from "react";
import {api} from "../service/api.ts";
import type {Me} from "../App.tsx";
import {formatLatency} from "./format.ts";

interface Props {
    me: Me;
    knownTopics: string[];
    run: (action: () => Promise<unknown>) => Promise<void>;
    onChange: (patch: Partial<Me>) => void;
}

export function ThisDevice({me, knownTopics, run, onChange}: Props) {
    const [name, setName] = useState(me.name);
    const [topic, setTopic] = useState("");
    const [test, setTest] = useState<string | undefined>();

    const rename = (e: FormEvent) => {
        e.preventDefault();
        run(async () => {
            const d = await api.register(me.token, name.trim() || me.name);
            onChange({name: d.name});
        });
    };
    const subscribe = (e: FormEvent) => {
        e.preventDefault();
        const t = topic.trim();
        if (!t) return;
        run(async () => {
            await api.subscribe(me.token, t);
            setTopic("");
            onChange({topics: await api.subscriptions(me.token)});
        });
    };
    const unsubscribe = (t: string) => run(async () => {
        await api.unsubscribe(me.token, t);
        onChange({topics: await api.subscriptions(me.token)});
    });
    const sendTest = () => run(async () => {
        setTest("Sending…");
        const started = Date.now();
        await api.notify({device: me.id, title: "Pushy test", body: `Sent at ${new Date().toLocaleTimeString()}`});
        setTest(`Sent in ${formatLatency(Date.now() - started)}. The arrival time shows up below once the notification is displayed.`);
        setTimeout(() => setTest(undefined), 15000);
    });

    return (
        <section className="card">
            <h2>This device</h2>
            <form className="inline" onSubmit={rename}>
                <input aria-label="Device name" value={name} onChange={e => setName(e.target.value)} maxLength={100}/>
                <button disabled={name.trim() === me.name || !name.trim()}>Rename</button>
            </form>

            <h3>Topics</h3>
            <div className="chips">
                {me.topics.map(t => (
                    <span className="chip" key={t}>
                        {t}
                        <button aria-label={`Unsubscribe from ${t}`} onClick={() => unsubscribe(t)}>×</button>
                    </span>
                ))}
                {me.topics.length === 0 && <span className="muted">Not subscribed to anything.</span>}
            </div>
            <form className="inline" onSubmit={subscribe}>
                <input list="known-topics" placeholder="Topic, e.g. home/door or home/*" value={topic}
                       onChange={e => setTopic(e.target.value)}/>
                <datalist id="known-topics">{knownTopics.map(t => <option key={t} value={t}/>)}</datalist>
                <button disabled={!topic.trim()}>Subscribe</button>
            </form>

            <div className="row">
                <button onClick={sendTest}>Send test notification</button>
                <span className="muted small">{test}</span>
            </div>
        </section>
    );
}
