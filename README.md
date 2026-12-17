# Pushy

Self-hosted push notifications for your own devices. Open the web app on a phone or computer, allow
notifications, pick topics, and send to them from scripts, cron jobs or Home Assistant with one `curl`.
Delivery runs through Firebase Cloud Messaging (Web Push).

```bash
curl -d "Backup finished" "https://<host>/api/admin/notify?topic=backup&title=NAS"
```

## Using the app

- **Enable notifications** registers the browser as a device (subscribed to `/`). On iPhone/iPad add
  Pushy to the home screen first (Share → Add to Home Screen) and open it from there; iOS only allows
  web push for installed apps.
- **Topics**: subscribe to exact topics (`home/door`) or patterns with `*` (`home/*`, `*`).
- **Send test notification** sends to this device only. Every displayed notification reports back, so
  *Recent notifications* and *All devices* show how long delivery took.

## API

The app has no login of its own; run it behind an authenticating proxy (Authelia in the homelab).

| Endpoint | |
|---|---|
| `POST /api/admin/notify` | Send. Fields as JSON, form or query string; a `text/plain` body is the message. |
| `POST /api/admin/notify-template` | Send with `titleTemplate` / `bodyTemplate` / `urlTemplate`, `${path.to.value}` filled from the request fields (query string + body). |
| `GET /api/admin/messages` | Recent notifications with delivered count and latency. |
| `GET /api/admin/devices`, `DELETE /api/admin/device/:id` | Devices and their topics. |
| `GET /api/admin/topics` | Topics in use. |
| `GET /api/health` | Health check. |

Notification fields:

| Field | Default | |
|---|---|---|
| `topic` | `/` | Devices subscribed to a matching topic receive it. |
| `title` | `Notification` | |
| `body` (or `message`) | empty | |
| `url` | app | `https://` link opened when the notification is tapped. |
| `imageUrl`, `iconUrl` | | Large image / icon. |
| `tag` | | A new notification with the same tag replaces the old one. |
| `ttl` | `86400` | Seconds FCM keeps trying; after that an undelivered push is dropped instead of arriving late. |
| `urgency` | `high` | Web Push urgency (`very-low`, `low`, `normal`, `high`). `high` wakes sleeping phones. |
| `device` | | Send to one device id instead of a topic. |

```bash
curl -H "Content-Type: application/json" \
  -d '{"topic":"home/door","title":"Door","body":"Front door opened","url":"https://ha.example.com"}' \
  https://<host>/api/admin/notify

# Templates are plain substitution (no code is evaluated)
curl -H "Content-Type: application/json" \
  -d '{"titleTemplate":"${sensor.name} is ${state}","sensor":{"name":"Door"},"state":"open"}' \
  https://<host>/api/admin/notify-template
```

### Webhooks from other apps

Query string and JSON body are merged, so a fixed webhook payload (Forgejo, Gitea, GitHub, ...) can be
turned into a notification by putting the templates into the webhook URL. Missing paths render as empty
text, so one template can cover several event types. A rendered `urlTemplate` must still start with
`https://`. Example for a Forgejo webhook (issues, issue comments, pull requests, reviews), URL-encoded:

```
https://<host>/api/admin/notify-template?topic=forgejo
  &titleTemplate=${repository.full_name}
  &bodyTemplate=${sender.login} ${action}: ${pull_request.title}${issue.title}
  &urlTemplate=${pull_request.html_url}${issue.html_url}
```

## Delivery delays

Pushy hands a message to FCM within milliseconds (the log shows `fcm=<ms>` per send, and receipts show
the end-to-end time). Remaining delays happen between FCM and the device:

- **Android**: allow Chrome (or the browser you installed Pushy with) to run unrestricted in the battery
  settings (Settings → Apps → Chrome → Battery → Unrestricted). Otherwise Doze and app standby hold
  pushes until the phone wakes up.
- **iPhone/iPad**: install the app to the home screen; Focus modes and Low Power Mode can still delay.
- **Desktop**: notifications arrive only while the browser is running.

## Running

Environment: `PORT` (3000), `DB_FILE` (`./data/db.sql`), `FCM_KEY_PATH` (`./key.json`, Firebase service
account), `DEFAULT_TTL` (86400).

```bash
docker run -p 3000:3000 -v ./key.json:/app/key.json:ro -v ./data:/app/data zwisler/pushy:latest
```

Development: `cd server && npm install && npm test && npm run dev` (needs Node 24+), and
`cd client && npm install && npm run dev` (Vite proxies `/api` to port 3000).

## Deployment

Every push to `main` runs tests, builds `zwisler/pushy:latest` (plus `sha-<commit>`), pushes it to Docker
Hub and calls the homelab webhook (`hooks.home.zwisler.dev/hooks/pushy`, secret `PUSHY_HOOK_TOKEN`),
which pulls the new image and restarts the `pushy` stack in homelab-nas. Pull requests only test and build.
