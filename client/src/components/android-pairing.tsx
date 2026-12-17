import {useEffect, useState} from "react";
import QRCode from "qrcode";
import {ANDROID_APK_URL, api} from "../service/api.ts";

interface Props {
    run: (action: () => Promise<unknown>) => Promise<void>;
    devices: number;
    onPaired: () => void;
}

// Pairs the Android app: a one-time link (QR code for the phone camera, or tap it on the phone itself).
export function AndroidPairing({run, devices, onPaired}: Props) {
    const [pairing, setPairing] = useState<{ link: string; qr: string; expiresAt: number }>();
    const [startDevices, setStartDevices] = useState(0);

    const start = () => run(async () => {
        const {code, expiresAt} = await api.pairing();
        const link = `pushy://pair?server=${encodeURIComponent(window.location.origin)}&code=${encodeURIComponent(code)}`;
        const qr = await QRCode.toDataURL(link, {margin: 1, width: 240});
        setStartDevices(devices);
        setPairing({link, qr, expiresAt});
    });

    // Poll for the new device while the code is shown; close the dialog once it appears.
    useEffect(() => {
        if (!pairing) return;
        if (devices > startDevices) {
            setPairing(undefined);
            return;
        }
        const timer = setInterval(onPaired, 3000);
        const expire = setTimeout(() => setPairing(undefined), pairing.expiresAt - Date.now());
        return () => {
            clearInterval(timer);
            clearTimeout(expire);
        };
    }, [pairing, devices, startDevices, onPaired]);

    return (
        <section className="card">
            <div className="row">
                <h2>Android app</h2>
                {!pairing && <button onClick={start}>Add Android device</button>}
            </div>
            {!pairing && (
                <p className="muted small">
                    The native app delivers instantly even when the phone sleeps, with icons and sounds per topic.
                    {" "}<a href={ANDROID_APK_URL}>Download the app</a>, then add the device here.
                </p>
            )}
            {pairing && (
                <div className="pairing">
                    <img src={pairing.qr} alt="Pairing QR code" width={240} height={240}/>
                    <div className="stack">
                        <p>Scan this code with the phone camera, or open the link on the phone. It works once and expires
                            in 10 minutes.</p>
                        <a className="button primary" href={pairing.link}>Open in Pushy app</a>
                        <a className="small" href={ANDROID_APK_URL}>App not installed yet? Download it.</a>
                        <button className="link" onClick={() => setPairing(undefined)}>Cancel</button>
                    </div>
                </div>
            )}
        </section>
    );
}
