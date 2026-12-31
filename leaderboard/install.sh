#!/usr/bin/env bash
# Installs the Ace Prodigy leaderboard as its own site (default: acerewards.com) on the VPS.
# Run as root:  bash <(curl -fsSL <raw url of this file>)
# Safe to run again: it updates the page and settings, keeps existing nginx/SSL config.
set -euo pipefail

DOMAIN="${DOMAIN:-acerewards.com}"
EMAIL="${LE_EMAIL:-aceprodigyop@gmail.com}"
WEB=/var/www/$DOMAIN
UPD=/root/leaderboard-updater
CONF=/etc/nginx/sites-available/$DOMAIN
SRC="${LEADERBOARD_SRC:-https://raw.githubusercontent.com/AceMediaSupport/AceMedia/refs/heads/claude/funny-hawking-Cifk7/leaderboard}"

say() { printf '\n== %s\n' "$*"; }

[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
command -v nginx >/dev/null || { echo "nginx is not installed. Stopping without changes."; exit 1; }
NODE=$(command -v node || true)
[ -n "$NODE" ] || { echo "Node.js is not installed. Install Node 18+ and run this again."; exit 1; }
"$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' \
  || { echo "Node $("$NODE" -v) is too old; need 18+."; exit 1; }

say "Downloading site files to $WEB"
mkdir -p "$WEB/data" "$UPD"
curl -fsSL "$SRC/index.html" -o "$WEB/index.html"
[ -f "$WEB/data/leaderboard.json" ] || curl -fsSL "$SRC/data/leaderboard.json" -o "$WEB/data/leaderboard.json"
curl -fsSL "$SRC/update_leaderboard.js" -o "$UPD/update_leaderboard.js"
chown -R www-data:www-data "$WEB"

say "nginx site for $DOMAIN"
if [ -f "$CONF" ]; then
  echo "Keeping existing $CONF"
else
  cat > "$CONF" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN www.$DOMAIN;
    root $WEB;
    index index.html;
    location = /data/leaderboard.json { add_header Cache-Control "no-store"; }
    location / { try_files \$uri \$uri/ /index.html; }
    location ~ /\. { deny all; }
}
NGINX
  ln -sf "$CONF" "/etc/nginx/sites-enabled/$DOMAIN"
  if ! nginx -t; then
    rm -f "$CONF" "/etc/nginx/sites-enabled/$DOMAIN"
    echo "nginx rejected the new site, so it was removed again. Nothing else changed."; exit 1
  fi
fi
systemctl reload nginx

say "HTTPS certificate"
if [ -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  echo "Certificate already exists."
elif getent hosts "$DOMAIN" >/dev/null; then
  command -v certbot >/dev/null || apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --redirect --non-interactive --agree-tos -m "$EMAIL" \
    || echo "Certificate failed. Check that $DOMAIN and www.$DOMAIN point to this server, then run this again."
else
  echo "$DOMAIN does not resolve yet. Add DNS A records for $DOMAIN and www pointing to this server,"
  echo "wait a few minutes, then run this installer again to get the certificate."
fi

say "Standings source"
echo "Paste your Rainbet API key and press Enter (typing is hidden)."
echo "No key yet? Just press Enter to use a Google Sheet or skip."
read -rs KEY; echo
CSV=""
[ -z "$KEY" ] && read -rp "Google Sheet CSV link (Enter to skip): " CSV

if [ -n "$KEY$CSV" ]; then
  umask 077
  : > "$UPD/.env"
  [ -n "$KEY" ] && printf 'RAINBET_API_KEY=%s\n' "$KEY" >> "$UPD/.env"
  [ -n "$CSV" ] && printf 'STANDINGS_CSV=%s\n' "$CSV" >> "$UPD/.env"
  printf 'LEADERBOARD_OUT=%s\n' "$WEB/data/leaderboard.json" >> "$UPD/.env"
  chmod 600 "$UPD/.env"

  say "First update"
  (cd "$UPD" && set -a && . ./.env && set +a && "$NODE" update_leaderboard.js) \
    || echo "First update failed (see above). The site still works with an empty board."
  chown www-data:www-data "$WEB/data/leaderboard.json" 2>/dev/null || true

  say "Scheduling updates every 5 minutes"
  RUN="cd $UPD && set -a && . ./.env && set +a && $NODE update_leaderboard.js >> update.log 2>&1"
  { crontab -l 2>/dev/null | grep -v 'leaderboard-updater' || true; echo "*/5 * * * * $RUN"; } | crontab -
elif [ -f "$UPD/.env" ]; then
  echo "Keeping your existing standings settings."
else
  echo "No source given: the board stays empty. Run this again once you have the key or sheet."
fi

say "Checking the page"
for u in "https://$DOMAIN/" "http://$DOMAIN/"; do
  curl -s -o /dev/null -w "$u  ->  HTTP %{http_code}\n" --max-time 10 "$u" || true
done
echo "Done. Other sites and automations on this server were not touched."
