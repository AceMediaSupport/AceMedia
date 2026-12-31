# Ace Prodigy x Rainbet leaderboard

**Live at https://acerewards.net**, hosted on Cloudflare Workers (no server needed).

- `worker.js` serves `index.html` and builds `/data/leaderboard.json` from the Rainbet affiliate API. The response is cached for 5 minutes and usernames are masked.
- The Rainbet key is the Worker secret `RAINBET_API_KEY`, set in Cloudflare → Workers & Pages → `acerewards-leaderboard` → Settings → Variables and Secrets.
- Routes `acerewards.net/*` and `www.acerewards.net/*` point to the Worker. www and http redirect to https://acerewards.net.
- To change the page, edit `index.html` and redeploy the Worker. Upload `worker.js` as the main module and `index.html` as a text module.

Prizes: $300 / $200 / $100, monthly, reset on the 1st at 00:00 UTC. Code: `AceProdigy`.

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
