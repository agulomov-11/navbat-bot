#!/usr/bin/env bash
# GitHub'dagi eng yangi kodni olib, botni qayta ishga tushiradi. Serverda root sifatida:
#   bash /opt/navbat-bot/deploy/update.sh
set -euo pipefail

APP_DIR=/opt/navbat-bot

git -C "$APP_DIR" pull -q --ff-only
cd "$APP_DIR"
npm ci --omit=dev --no-fund --no-audit --loglevel=error
chown -R root:root "$APP_DIR"
chown -R navbat:navbat "$APP_DIR/data"
chown root:navbat "$APP_DIR/.env" && chmod 640 "$APP_DIR/.env"
cp "$APP_DIR/deploy/navbat-bot.service" /etc/systemd/system/
systemctl daemon-reload
systemctl restart navbat-bot
sleep 5
systemctl --no-pager --lines=5 status navbat-bot || true
echo "✅ Bot yangilandi"
