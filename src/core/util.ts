// Kichik yordamchi funksiyalar.

/** Berilgan vaqt Toshkentda qaysi kunga to'g'ri kelishini "YYYY-MM-DD" ko'rinishida qaytaradi. */
export function tashkentDay(now: Date): string {
  // "en-CA" formati aynan YYYY-MM-DD beradi.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Telefon raqamini bitta ko'rinishga keltiradi: +998XXXXXXXXX.
 * "90 555 01 23", "+998 90 555-01-23", "998905550123" hammasi bir xil bo'ladi.
 * Noto'g'ri bo'lsa null qaytaradi.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = input.replace(/\D/g, "");
  if (digits.length === 9) digits = "998" + digits;
  if (digits.length !== 12 || !digits.startsWith("998")) return null;
  return "+" + digits;
}

/** Ism-familiyani tozalaydi: ortiqcha bo'shliqlarni olib tashlaydi. */
export function cleanName(input: string | null | undefined): string | null {
  if (!input) return null;
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return null;
  return name;
}
