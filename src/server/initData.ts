// Mini app'dan kelgan so'rov rostdan Telegram'dan va aynan shu odamdan ekanini tekshirish.
//
// Telegram mini app ochilganda unga "initData" beradi: foydalanuvchi ma'lumoti + imzo (hash).
// Imzoni faqat bot tokenini biladigan kishi yasay oladi, ya'ni biz. Shuning uchun:
//   - initData'ni soxtalashtirib bo'lmaydi (boshqa odam nomidan so'rov yuborib bo'lmaydi);
//   - foydalanuvchi ID sini sahifadan emas, shu tekshiruvdan olamiz.
// Qoida: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app

import crypto from "node:crypto";

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

/** 24 soatdan eski initData qabul qilinmaydi. */
const MAX_AGE_SECONDS = 24 * 60 * 60;

export function verifyInitData(initData: string, botToken: string, nowMs = Date.now()): TelegramUser | null {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");

  // "kalit=qiymat" qatorlari, alifbo tartibida, \n bilan ulangan
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = crypto.createHmac("sha256", secret).update(dataCheckString).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || nowMs / 1000 - authDate > MAX_AGE_SECONDS) return null;

  try {
    const user = JSON.parse(params.get("user") ?? "");
    if (typeof user?.id !== "number") return null;
    return user as TelegramUser;
  } catch {
    return null;
  }
}

/** Testlar uchun: to'g'ri imzoli initData yasaydi. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
