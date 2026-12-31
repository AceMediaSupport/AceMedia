# Ace Prodigy x Rainbet leaderboard

A static page (`index.html`) that reads `data/leaderboard.json`. `update_leaderboard.js` runs from cron on the VPS and rewrites that file every 5 minutes. Usernames are masked before they're written.

Prizes: $300 / $200 / $100, monthly, reset on the 1st at 00:00 UTC. Code: `AceProdigy`.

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
3. Set that link as `STANDINGS_CSV` in the cron line below.

Changes to the sheet show on the site within about 10 minutes, since Google takes a few minutes to refresh the published copy.

Anyone with the published link can read full usernames, so don't share it.

## Deploy on the VPS

```bash
# public site
mkdir -p /var/www/leaderboard/data
cp index.html /var/www/leaderboard/
cp data/leaderboard.json /var/www/leaderboard/data/
chown -R www-data:www-data /var/www/leaderboard

# updater, kept outside the web root
mkdir -p /root/leaderboard-updater
cp update_leaderboard.js /root/leaderboard-updater/

# run every 5 minutes (Node 18+). Manual mode with a Google Sheet:
( crontab -l; echo '*/5 * * * * cd /root/leaderboard-updater && LEADERBOARD_OUT=/var/www/leaderboard/data/leaderboard.json STANDINGS_CSV="PASTE_SHEET_CSV_LINK" node update_leaderboard.js >> update.log 2>&1' ) | crontab -
```

When the Rainbet key arrives, swap `STANDINGS_CSV=...` for `RAINBET_API_KEY=your_key` in that cron line.

Serve it at `aceprodigyofficial.com/leaderboard/` by adding this inside the existing `server_name aceprodigyofficial.com` block:

```nginx
location /leaderboard/ { alias /var/www/leaderboard/; try_files $uri $uri/ /leaderboard/index.html; }
location = /leaderboard/data/leaderboard.json { alias /var/www/leaderboard/data/leaderboard.json; add_header Cache-Control "no-store"; }
```

## Rainbet API

The default endpoint is `https://services.rainbet.com/v1/external/affiliates?start_at=YYYY-MM-DD&end_at=YYYY-MM-DD&key=KEY`. Ask Rainbet's affiliate team for the key and to confirm the address. If they give you a different one, set `RAINBET_API_URL`.
