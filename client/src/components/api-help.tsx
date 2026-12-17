import {useState} from "react";

export function ApiHelp() {
    const origin = window.location.origin;
    const examples = [
        ["Simple", `curl -d "Backup finished" "${origin}/api/admin/notify?topic=backup&title=NAS"`],
        ["JSON", `curl -H "Content-Type: application/json" \\
  -d '{"topic":"home/door","title":"Door","body":"Front door opened","url":"https://ha.example.com"}' \\
  ${origin}/api/admin/notify`],
        ["Template", `curl -H "Content-Type: application/json" \\
  -d '{"titleTemplate":"\${name} is \${state}","bodyTemplate":"at \${time}","name":"Door","state":"open","time":"12:00"}' \\
  ${origin}/api/admin/notify-template`],
    ];
    const [copied, setCopied] = useState<number | undefined>();

    return (
        <details className="card">
            <summary><h2>API</h2></summary>
            <p className="muted small">
                Fields: <code>topic</code> (default <code>/</code>), <code>title</code>, <code>body</code>,
                {" "}<code>url</code>, <code>imageUrl</code>, <code>iconUrl</code>, <code>tag</code> (replaces an older
                notification with the same tag), <code>ttl</code> (seconds; undelivered pushes are dropped after it,
                default one day), <code>priority</code> (<code>min</code>, <code>low</code>, <code>default</code>,
                {" "}<code>high</code>, <code>urgent</code>; <code>min</code>/<code>low</code> may wait until the phone
                wakes up), <code>symbol</code> (status bar icon in the Android app, e.g. <code>check</code>,
                {" "}<code>warning</code>), <code>color</code> (<code>#rrggbb</code>). Subscriptions may use <code>*</code>
                {" "}as a wildcard.
            </p>
            {examples.map(([label, cmd], i) => (
                <div key={label} className="code">
                    <div className="row">
                        <span className="small muted">{label}</span>
                        <button className="link" onClick={() => navigator.clipboard.writeText(cmd).then(() => setCopied(i))}>
                            {copied === i ? "Copied" : "Copy"}
                        </button>
                    </div>
                    <pre>{cmd}</pre>
                </div>
            ))}
        </details>
    );
}
