import {createApp} from "./app.js";
import {openDb} from "./db.js";
import {createFirebaseSender} from "./push.js";
import {readFileSync} from "node:fs";

// Firebase options handed to the Android app at pairing (public values from google-services.json).
// The sender id is the project number, the second part of the app id "1:<number>:android:<hash>".
function androidFirebaseOptions() {
    const appId = process.env.FCM_ANDROID_APP_ID;
    const apiKey = process.env.FCM_ANDROID_API_KEY;
    if (!appId || !apiKey) {
        console.log("Android app disabled: FCM_ANDROID_APP_ID / FCM_ANDROID_API_KEY not set");
        return undefined;
    }
    const projectId = process.env.FCM_PROJECT_ID
        ?? JSON.parse(readFileSync(process.env.FCM_KEY_PATH ?? "./key.json", "utf8")).project_id;
    return {projectId, appId, apiKey, senderId: appId.split(":")[1]};
}

const port = Number(process.env.PORT ?? 3000);
const store = openDb();
const send = await createFirebaseSender();
const server = createApp({store, send, androidFirebase: androidFirebaseOptions()}).listen(port, () => console.log(`pushy listening on :${port}`));

// Node runs as PID 1 in the container: handle SIGTERM ourselves so `docker stop` is instant.
for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
        console.log(`${signal}, shutting down`);
        server.close(() => {
            store.close();
            process.exit(0);
        });
        server.closeAllConnections();
        setTimeout(() => process.exit(0), 5000).unref();
    });
}
