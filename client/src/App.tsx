import {useCallback, useEffect, useState} from "react";
import {api, type Device, type Message} from "./service/api.ts";
import {defaultDeviceName, enablePush, isIos, pushState, type PushState} from "./service/firebase.ts";
import {ThisDevice} from "./components/this-device.tsx";
import {SendForm} from "./components/send-form.tsx";
import {History} from "./components/history.tsx";
import {Devices} from "./components/devices.tsx";
import {ApiHelp} from "./components/api-help.tsx";
import {AndroidPairing} from "./components/android-pairing.tsx";

const TOKEN_KEY = "pushy.token";
const NAME_KEY = "pushy.name";

export interface Me {
    token: string;
    id: number;
    name: string;
    topics: string[];
}

function App() {
    const [state, setState] = useState<PushState | "loading">("loading");
    const [me, setMe] = useState<Me | undefined>();
    const [devices, setDevices] = useState<Device[]>([]);
    const [messages, setMessages] = useState<Message[]>([]);
    const [error, setError] = useState<string | undefined>();

    const refresh = useCallback(async () => {
        const [d, m] = await Promise.all([api.devices(), api.messages()]);
        setDevices(d);
        setMessages(m);
    }, []);

    const refreshQuietly = useCallback(() => {
        refresh().catch(() => undefined);
    }, [refresh]);

    const run = useCallback(async (action: () => Promise<unknown>) => {
        setError(undefined);
        try {
            await action();
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
    }, []);

    const connect = useCallback(() => run(async () => {
        const token = await enablePush();
        const previous = localStorage.getItem(TOKEN_KEY) ?? undefined;
        const name = localStorage.getItem(NAME_KEY) ?? defaultDeviceName();
        const device = await api.register(token, name, previous !== token ? previous : undefined);
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(NAME_KEY, device.name);
        setMe({token, id: device.id, name: device.name, topics: await api.subscriptions(token)});
        setState("granted");
        await refresh();
    }), [run, refresh]);

    useEffect(() => {
        pushState().then(s => {
            setState(s);
            if (s === "granted") connect();
        });
        refresh().catch(() => undefined);
        // The service worker tells open windows about every push, so history updates live.
        const onMessage = (e: MessageEvent) => {
            if (e.data?.type === "pushy:received") setTimeout(() => refresh().catch(() => undefined), 1000);
        };
        navigator.serviceWorker?.addEventListener("message", onMessage);
        return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
    }, [connect, refresh]);

    const updateMe = (patch: Partial<Me>) => setMe(m => (m ? {...m, ...patch} : m));
    const topics = [...new Set(["/", ...devices.flatMap(d => d.topics)])].sort();

    return (
        <main>
            <header>
                <img src="/icon.svg" alt="" width={40} height={40}/>
                <h1>Pushy</h1>
                <StatusPill state={state}/>
            </header>

            {error && <div className="alert error" role="alert">{error}</div>}

            {state === "needs-install" && (
                <div className="alert">
                    On {isIos ? "iPhone and iPad" : "this device"} notifications only work for installed apps:
                    tap <b>Share</b> → <b>Add to Home Screen</b>, then open Pushy from the home screen.
                </div>
            )}
            {state === "unsupported" && <div className="alert">This browser does not support push notifications.</div>}
            {state === "denied" && (
                <div className="alert">Notifications are blocked. Allow them in the site settings of your browser and reload.</div>
            )}
            {state === "default" && (
                <section className="card hero">
                    <p>Get notifications on this device.</p>
                    <button className="primary" onClick={connect}>Enable notifications</button>
                </section>
            )}

            {me && <ThisDevice me={me} run={run} onChange={patch => {
                updateMe(patch);
                if (patch.name) localStorage.setItem(NAME_KEY, patch.name);
                refresh();
            }} knownTopics={topics}/>}

            <SendForm topics={topics} me={me} run={run} onSent={refresh}/>
            <History messages={messages} onRefresh={() => run(refresh)}/>
            <Devices devices={devices} me={me} run={run} onChange={refresh}/>
            <AndroidPairing run={run} devices={devices.length} onPaired={refreshQuietly}/>
            <ApiHelp/>
        </main>
    );
}

function StatusPill({state}: { state: PushState | "loading" }) {
    const [label, cls] = state === "granted" ? ["Notifications on", "ok"]
        : state === "loading" ? ["…", ""]
            : state === "default" ? ["Not enabled", "warn"]
                : ["Unavailable", "bad"];
    return <span className={`pill ${cls}`}>{label}</span>;
}

export default App;
