# Pushy

Self-hosted push notifications for your own devices. Open the web app on a phone or computer, allow
notifications, pick topics, and send to them from scripts, cron jobs or Home Assistant with one `curl`.
Delivery runs through Firebase Cloud Messaging: Web Push for browsers, and a native Android app for
instant delivery on phones (see [Android app](#android-app)).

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
| `priority` | `default` | `min`, `low`, `default`, `high`, `urgent`. In the Android app it sets the importance of the topic's notification channel; `min`/`low` are sent with normal FCM priority (may wait until the phone wakes up), the others with high priority. |
| `symbol` | `bell` | Status bar icon in the Android app: `bell`, `check`, `warning`, `error`, `question`, `info`, `alarm`, `calendar`, `chart`, `robot`, `server`, `backup`, `cloud`, `sync`, `download`, `rocket`, `build`, `bolt`, `shield`, `lock`, `home`, `door`, `thermostat`, `water`, `mail`, `person`, `heart`, `fitness`, `package`, `cart`, `car`, `cake`. |
| `color` | | Accent colour in the Android app, `#rrggbb`. |
| `urgency` | from `priority` | Web Push urgency (`very-low`, `low`, `normal`, `high`): `normal` for `min`/`low`, otherwise `high`, which wakes sleeping phones. |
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
text, and `${a|b|c}` takes the first alternative that is not empty, so one template covers several event
types. A rendered `urlTemplate` must still start with `https://`. Example for a Forgejo webhook (issues,
issue comments, pull requests, reviews), URL-encoded:

```
https://<host>/api/admin/notify-template?topic=/forgejo&symbol=build&color=%23ff6600
  &iconUrl=https://<forgejo>/assets/img/apple-touch-icon.png
  &titleTemplate=${repository.full_name}
  &bodyTemplate=${sender.login} ${action} #${number|issue.number}: ${pull_request.title|issue.title}
  &urlTemplate=${comment.html_url|pull_request.html_url|issue.html_url}
```

A comment on a pull request carries both `issue` and `pull_request`; the fallbacks keep title and link single.

## Android app

The app in `android/` receives FCM messages directly instead of through the browser. Android delivers
high-priority FCM messages to a native app at once even when the phone is idle (Doze), so it is the
recommended way to get notifications on Android. Each topic gets its own notification channel, so sound,
vibration and "override Do Not Disturb" can be set per topic in the Android settings, and senders can choose
the status bar icon (`symbol`) and colour (`color`).

1. Install the APK from the [`android` release](https://github.com/zwisler-a/pushy/releases/tag/android)
   (`pushy.apk`; to get updates automatically, add the repo to [Obtainium](https://github.com/ImranR98/Obtainium)).
2. In the web app, tap **Add Android device**. Scan the QR code with the phone camera or open the link on the
   phone; the app pairs itself (one-time code, valid 10 minutes).
3. In the app, allow notifications and **background delivery** (battery optimisation off), then add topics.

How it works:

- The app talks to `/api/device/*`. These endpoints must be reachable without the proxy login
  (Authelia bypass) because a native app cannot log in there: `/api/device/pair` needs the one-time code from
  the admin UI, every other call authenticates with the device secret returned at pairing (stored hashed).
- FCM addresses the app by its Firebase Installation ID (`register()` / `onRegistered`, the replacement for
  the deprecated registration tokens); messages are data-only with Android priority `high`, so the app always
  builds the notification itself and reports a delivery receipt.
- Firebase is configured at runtime from the server (`FCM_ANDROID_APP_ID`, `FCM_ANDROID_API_KEY`, the
  public values of the Android app registered in the Firebase project, package `de.zwisler.pushy`), so the
  APK contains no project config.

Building: `cd android && ./gradlew assembleDebug` (JDK 21, Android SDK with platform 37.2). Release builds
are signed in CI with the secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`; the same key
must be used for every release, otherwise Android refuses the update.

## Delivery delays

Pushy hands a message to FCM within milliseconds (the log shows `fcm=<ms>` per send, and receipts show
the end-to-end time). Remaining delays happen between FCM and the device:

- **Android**: use the [Android app](#android-app). With web push, allow Chrome (or the browser you installed Pushy with) to run unrestricted in the battery
  settings (Settings → Apps → Chrome → Battery → Unrestricted). Otherwise Doze and app standby hold
  pushes until the phone wakes up.
- **iPhone/iPad**: install the app to the home screen; Focus modes and Low Power Mode can still delay.
- **Desktop**: notifications arrive only while the browser is running.

## Running

Environment: `PORT` (3000), `DB_FILE` (`./data/db.sql`), `FCM_KEY_PATH` (`./key.json`, Firebase service
account), `DEFAULT_TTL` (86400), `FCM_ANDROID_APP_ID` + `FCM_ANDROID_API_KEY` (enable the Android app;
from the `google-services.json` of the Android app in the Firebase project), `FCM_PROJECT_ID` (default: from
`key.json`).

```bash
docker run -p 3000:3000 -v ./key.json:/app/key.json:ro -v ./data:/app/data zwisler/pushy:latest
```

Development: `cd server && npm install && npm test && npm run dev` (needs Node 24+), and
`cd client && npm install && npm run dev` (Vite proxies `/api` to port 3000).

## Deployment

Every push to `main` runs tests, builds `zwisler/pushy:latest` (plus `sha-<commit>`), pushes it to Docker
Hub, publishes the signed Android APK and calls the homelab webhook (`hooks.home.zwisler.dev/hooks/pushy`, secret `PUSHY_HOOK_TOKEN`),
which pulls the new image and restarts the `pushy` stack in homelab-nas. Pull requests only test and build.
