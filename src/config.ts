// Sozlamalar: hammasi .env faylidan o'qiladi. Kodda token yoki parol YOZILMAYDI.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Loyiha papkasi (package.json turgan joy). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  // .env bo'lmasa, qiymatlar kompyuterning o'z muhit o'zgaruvchilaridan olinadi
}

function numberOrNull(value: string | undefined): number | null {
  if (!value || value.trim() === "") return null;
  const n = Number(value.trim());
  return Number.isSafeInteger(n) ? n : null;
}

const botToken = process.env.BOT_TOKEN?.trim() ?? "";
if (!botToken) {
  console.error("BOT_TOKEN topilmadi. .env.example dan nusxa olib, .env faylini to'ldiring.");
  process.exit(1);
}

export const config = {
  botToken,
  /** Birinchi (bosh) admin. Bo'sh bo'lsa, bot /start da sizning ID ingizni aytadi. */
  adminId: numberOrNull(process.env.ADMIN_ID),
  /** Bo'sh bo'lsa, baza data/pgdata papkasida saqlanadi (PGlite, alohida server kerak emas). */
  databaseUrl: process.env.DATABASE_URL?.trim() || null,
  port: numberOrNull(process.env.PORT) ?? 8790,
  dataDir: path.join(ROOT, "data"),
  publicDir: path.join(ROOT, "public"),
};

/**
 * Mini app manzili (https). Serverda .env dagi WEBAPP_URL ishlatiladi.
 * Kompyuterda esa tunnel har safar yangi manzil beradi va uni data/webapp-url.txt ga yozadi.
 */
export function webAppUrl(): string | null {
  const fromEnv = process.env.WEBAPP_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  try {
    const url = fs.readFileSync(path.join(config.dataDir, "webapp-url.txt"), "utf8").trim();
    return url.startsWith("https://") ? url.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}
