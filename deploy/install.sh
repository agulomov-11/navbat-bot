#!/usr/bin/env bash
# Botni Ubuntu serverga o'rnatadi (sartaroshxona va quiz botlari turgan serverga ham). root sifatida:
#   curl -fsSL https://raw.githubusercontent.com/agulomov-11/navbat-bot/main/deploy/install.sh | bash
# Qayta ishga tushirsa ham bo'ladi: .env va data/ (baza) ga tegmaydi.
set -euo pipefail

APP_DIR=/opt/navbat-bot
REPO=https://github.com/agulomov-11/navbat-bot.git
SERVICE=navbat-bot
export DEBIAN_FRONTEND=noninteractive

if [ "$(id -u)" -ne 0 ]; then
    echo "Bu skriptni root sifatida ishga tushiring." >&2
    exit 1
fi

echo "==> 1/5 Kerakli dasturlar (Node.js, git, Caddy)..."
apt-get update -qq
apt-get install -y -qq nodejs npm git curl gnupg ca-certificates >/dev/null
if ! command -v caddy >/dev/null; then
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
fi
timedatectl set-timezone Asia/Tashkent || true

echo "==> 2/5 Kod GitHub'dan yuklanmoqda..."
id -u navbat >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin navbat
if [ -d "$APP_DIR/.git" ]; then
    git -C "$APP_DIR" pull -q --ff-only
else
    git clone -q "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"
npm ci --omit=dev --no-fund --no-audit --loglevel=error
mkdir -p "$APP_DIR/data"
# Kodni faqat root o'zgartiradi; bot faqat data/ ga yozadi, .env ni faqat o'qiydi
chown -R root:root "$APP_DIR"
chown -R navbat:navbat "$APP_DIR/data"
[ -f "$APP_DIR/.env" ] && chown root:navbat "$APP_DIR/.env" && chmod 640 "$APP_DIR/.env"

echo "==> 3/5 Bot doimiy ishlaydigan qilinmoqda..."
cp "$APP_DIR/deploy/$SERVICE.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1

echo "==> 4/5 Mini app uchun doimiy https manzil..."
IP=$(curl -4 -fsS -m 10 https://api.ipify.org)
HOST="navbat.${IP//./-}.sslip.io"
mkdir -p /etc/caddy/sites
sed "s/__HOST__/$HOST/" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/sites/navbat.caddy
# Har bir loyiha /etc/caddy/sites/ da alohida faylda turadi
grep -qs 'import sites/\*' /etc/caddy/Caddyfile || echo 'import sites/*.caddy' >> /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1
systemctl reload-or-restart caddy

echo "==> 5/5 Yakunlash..."
if [ -f "$APP_DIR/.env" ]; then
    systemctl restart "$SERVICE"
    sleep 5
    systemctl --no-pager --lines=5 status "$SERVICE" || true
    echo "✅ Bot ishga tushdi"
else
    echo "✅ O'rnatildi. Endi .env faylini $APP_DIR ga yuklang (README, «Serverga qo'yish»)."
fi
echo "Mini app manzili (.env dagi WEBAPP_URL): https://$HOST"
