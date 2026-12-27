#!/usr/bin/env bash
# GitHub'dagi eng yangi kodni olib, botni qayta ishga tushiradi. Serverda root sifatida:
#   bash /opt/navbat-bot/deploy/update.sh
set -euo pipefail

APP_DIR=/opt/navbat-bot

# Avval yangi kodni olamiz, keyin skriptning YANGI nusxasini qaytadan ishga tushiramiz
# (aks holda bash yarim eski, yarim yangi skriptni bajarib qo'yishi mumkin).
if [ "${1:-}" != "--pulled" ]; then
    git -C "$APP_DIR" pull -q --ff-only
    exec bash "$APP_DIR/deploy/update.sh" --pulled
fi
cd "$APP_DIR"
npm ci --omit=dev --no-fund --no-audit --loglevel=error
chown -R root:root "$APP_DIR"
chown -R navbat:navbat "$APP_DIR/data"
chown root:navbat "$APP_DIR/.env" && chmod 640 "$APP_DIR/.env"
cp "$APP_DIR/deploy/navbat-bot.service" /etc/systemd/system/
systemctl daemon-reload

# Caddy sozlamasi o'zgargan bo'lsa (masalan, rasm hajmi chegarasi), uni ham yangilaymiz
SITE=/etc/caddy/sites/navbat.caddy
HOST=$(grep -m1 -o 'navbat\.[^ ]*\.sslip\.io' "$SITE" || true)
if [ -n "$HOST" ]; then
    sed "s/__HOST__/$HOST/" "$APP_DIR/deploy/Caddyfile" > /tmp/navbat.caddy
    if ! cmp -s /tmp/navbat.caddy "$SITE"; then
        cp "$SITE" /tmp/navbat.caddy.old
        cp /tmp/navbat.caddy "$SITE"
        if caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
            systemctl reload caddy && echo "Caddy yangilandi"
        else
            cp /tmp/navbat.caddy.old "$SITE" && echo "Caddy sozlamasida xato, eskisi qoldirildi"
        fi
    fi
fi

systemctl restart navbat-bot
sleep 5
systemctl --no-pager --lines=5 status navbat-bot || true
echo "✅ Bot yangilandi"
