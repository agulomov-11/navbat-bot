// Shifokor rasmi. Telefon rasmni o'zi kichraytirib (512x512 JPEG) yuboradi,
// server esa faqat tekshiradi va rasm ichidagi qo'shimcha ma'lumotlarni (EXIF: GPS joylashuv,
// telefon modeli, sana) olib tashlaydi. Rasmning o'zi o'zgarmaydi.

import { AppError } from "./errors.js";

/** Kichraytirilgan rasm odatda 40-90 KB bo'ladi. Bundan kattasi qabul qilinmaydi. */
export const MAX_PHOTO_BYTES = 300 * 1024;

const BAD_PHOTO = "Rasm yuklanmadi. Boshqa rasm tanlab ko\u2018ring.";

/** "data:image/jpeg;base64,...." -> toza JPEG baytlari. */
export function parsePhoto(dataUrl: unknown): Buffer {
  const prefix = "data:image/jpeg;base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix)) throw new AppError("BAD_INPUT", BAD_PHOTO);
  const bytes = Buffer.from(dataUrl.slice(prefix.length), "base64");
  if (bytes.length > MAX_PHOTO_BYTES) throw new AppError("BAD_INPUT", "Rasm juda katta.");
  return stripJpegMetadata(bytes);
}

/**
 * JPEG bo'laklardan iborat: FF D8 (boshi), keyin [FF, tur, uzunlik(2 bayt), ma'lumot]...,
 * FF DA dan keyin rasmning o'zi keladi. APP1..APP15 (EXIF, XMP...) va COM (izoh)
 * bo'laklarini tashlab, qolganini (rasm uchun keraklilarni) o'z holicha qoldiramiz.
 */
export function stripJpegMetadata(jpeg: Buffer): Buffer {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new AppError("BAD_INPUT", BAD_PHOTO);
  const keep: Buffer[] = [jpeg.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= jpeg.length) {
    if (jpeg[i] !== 0xff) throw new AppError("BAD_INPUT", BAD_PHOTO);
    const marker = jpeg[i + 1];
    if (marker === 0xff) { i++; continue; } // to'ldiruvchi bayt
    if (marker === 0xda) { keep.push(jpeg.subarray(i)); return Buffer.concat(keep); } // rasmning o'zi
    const length = jpeg.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > jpeg.length) throw new AppError("BAD_INPUT", BAD_PHOTO);
    const isMeta = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMeta) keep.push(jpeg.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  throw new AppError("BAD_INPUT", BAD_PHOTO); // rasm qismi topilmadi
}
