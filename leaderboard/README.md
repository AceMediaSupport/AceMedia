# Ace Prodigy x Rainbet leaderboard

A static page (`index.html`) that reads `data/leaderboard.json`. Run `update_leaderboard.js` from cron on the VPS to refill that file from the Rainbet affiliate API. The API key stays on the server, and usernames are masked before they're written.

Prizes: $300 / $200 / $100, monthly, reset on the 1st at 00:00 UTC. Code: `AceProdigy`.

## Deploy on the VPS

```bash
mkdir -p /var/www/leaderboard
cp -r index.html update_leaderboard.js data /var/www/leaderboard/
chown -R www-data:www-data /var/www/leaderboard

# test once (needs Node 18+)
cd /var/www/leaderboard && RAINBET_API_KEY=your_key node update_leaderboard.js

# then refresh every 5 minutes
( crontab -l; echo '*/5 * * * * cd /var/www/leaderboard && RAINBET_API_KEY=your_key node update_leaderboard.js >> update.log 2>&1' ) | crontab -
```

Point an nginx `server` block (e.g. `rainbet.aceprodigyofficial.com`) at `/var/www/leaderboard`.

## Rainbet API

The default endpoint is `https://services.rainbet.com/v1/external/affiliates?start_at=YYYY-MM-DD&end_at=YYYY-MM-DD&key=KEY`. Confirm it, and get your key, from your Rainbet affiliate dashboard. If Rainbet gives you a different URL, set `RAINBET_API_URL`.
