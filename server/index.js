import {createApp} from "./app.js";
import {openDb} from "./db.js";
import {createFirebaseSender} from "./push.js";

const port = Number(process.env.PORT ?? 3000);
const store = openDb();
const send = await createFirebaseSender();
const server = createApp({store, send}).listen(port, () => console.log(`pushy listening on :${port}`));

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
