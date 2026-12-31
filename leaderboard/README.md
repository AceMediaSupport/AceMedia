# Ace Prodigy x Rainbet leaderboard

**Live at https://acerewards.net**, hosted on Cloudflare Workers (no server needed).

- `worker.js` serves `index.html` with this month's standings already inside it, so the board draws without waiting for a second request. It also serves:
  - `/data/leaderboard.json`: this month's top 10 from Rainbet (5 min cache).
  - `/data/history.json`: the top 3 of the last 3 finished months, for the Past winners section, which stays hidden until a month has winners (6 h cache).
  - `/data/live.json`: whether Ace Prodigy is live on Kick (1 min cache). The live banner and stream embed appear only while live. It uses Kick's public channel endpoint. If Kick blocks that, add the secrets `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET` from a Kick developer app to use the official API.
  - `/inter.woff2` (self-hosted font), `/og.jpg` (link-preview image, made from `og.html`), `/robots.txt` and `/sitemap.xml`.
- Usernames are masked inside the Worker before anything leaves it.
- The Rainbet key is the Worker secret `RAINBET_API_KEY`, set in Cloudflare → Workers & Pages → `acerewards-leaderboard` → Settings → Variables and Secrets.
- Routes `acerewards.net/*` and `www.acerewards.net/*` point to the Worker. www and http redirect to https://acerewards.net.
- To deploy, upload `worker.js` as the main module, `index.html`, `overlay.html` and `control.html` as text modules, and `inter.woff2` and `og.jpg` as data modules (`application/octet-stream`). Include the binding `{"type":"durable_object_namespace","name":"SESSION","class_name":"SessionStore"}` and keep secrets with `keep_bindings: ["secret_text"]`. The `v1` migration that created `SessionStore` has already run, so don't send it again.
- Lighthouse (mobile): 100 performance, 100 accessibility, 100 best practices, 100 SEO.

Prizes: $300 / $200 / $100, monthly, reset on the 1st at 00:00 UTC. Code: `AceProdigy`.

## OBS overlay

`overlay.html` is served at https://acerewards.net/overlay as a 1920x1080 OBS Browser Source. Its leaderboard updates every minute.

| Scene | URL |
|---|---|
| Gameplay layout | `https://acerewards.net/overlay` |
| Gameplay with session stats | `https://acerewards.net/overlay?spent=1500&won=0` |
| Big panel left empty for chat | `https://acerewards.net/overlay?panel=chat` |
| Starting Soon (10 min timer) | `https://acerewards.net/overlay?scene=starting&min=10` |
| Be Right Back | `https://acerewards.net/overlay?scene=brb` |
| Ending | `https://acerewards.net/overlay?scene=ending` |

**Spent / Won boxes:** open the private link `https://acerewards.net/c/<CONTROL_PIN>` on your phone. `CONTROL_PIN` is a Worker secret, and changing it changes the link. There's no PIN screen. Whatever you add there appears under the webcam within about 3 seconds. The same page can switch the boxes to Prize pool / Time left, or reset both to $0 for a new stream.

Add `&preview` to see placeholder boxes in a normal browser. In the gameplay layout, put the game capture under the overlay at x 16, y 16, size 1368 x 896, and the webcam at x 1400, y 16, size 504 x 340.

## Alternative: self-hosting on a server

`update_leaderboard.js` and `install.sh` are a server-based option (cron + nginx) that can also read standings from a Google Sheet or CSV. It isn't used for the live site.

## Where the standings come from

The script uses the first of these it finds:

1. **Rainbet API.** Used when `RAINBET_API_KEY` is set. Fully automatic.
2. **A Google Sheet.** Used when `STANDINGS_CSV` is a published Sheet link. You edit the sheet from your phone.
3. **`standings.csv`** next to the script. You edit it on the VPS.

Options 2 and 3 use the same two columns:

```
username,wagered
PlayerOne,1250.50
PlayerTwo,"$1,040.25"
```

Any order works: the script sorts the rows, keeps the top 10, and accepts amounts with `$` and commas.

### Google Sheet setup (manual updates from your phone)

1. Make a new Google Sheet. Put `username` in A1 and `wagered` in B1, then one player per row.
2. Go to File → Share → **Publish to web**. Pick the sheet, choose **Comma-separated values (.csv)**, and click Publish. Copy the link.
3. Paste that link when the installer asks for a Google Sheet CSV link.

Changes to the sheet show on the site within about 10 minutes, since Google takes a few minutes to refresh the published copy.

Anyone with the published link can read full usernames, so don't share it.

## Deploy on the VPS

1. In Cloudflare DNS for `acerewards.net`, add A records `@` and `www` pointing to `187.124.66.160` (DNS only / grey cloud until HTTPS works).
2. In the Hostinger browser terminal, as root:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/AceMediaSupport/AceMedia/refs/heads/claude/funny-hawking-Cifk7/leaderboard/install.sh)
```

The installer copies the page to `/var/www/acerewards.net`, adds an nginx site, gets a Let's Encrypt certificate once DNS resolves, asks for the Rainbet key (hidden) or a Google Sheet link, stores it in `/root/leaderboard-updater/.env` (root only), and schedules the update every 5 minutes. Running it again is safe. Use `DOMAIN=other.com bash <(...)` for a different domain.

## Rainbet API

The default endpoint is `https://services.rainbet.com/v1/external/affiliates?start_at=YYYY-MM-DD&end_at=YYYY-MM-DD&key=KEY`. Ask Rainbet's affiliate team for the key and to confirm the address. If they give you a different one, set `RAINBET_API_URL`.
