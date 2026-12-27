// Bot chatga yuboradigan xabarlar matni (dizayndagi "Xabar chatga keladi" ekrani).

import type { Notice } from "./types.js";

export function noticeText(n: Notice): string {
  const place = `Raqamingiz ${n.number}, ${n.room}-xona.`;
  switch (n.kind) {
    case "come":
      return n.etaMinutes != null && n.etaAt
        ? `Navbatingizga taxminan ${n.etaMinutes} daqiqa qoldi (${n.etaAt} atrofida).\n` +
            `Oldingizda ${n.ahead} kishi. Klinikaga yetib keling.\n${place}`
        : `Oldingizda ${n.ahead} kishi qoldi.\nKlinikaga yetib keling.\n${place}`;
    case "ready":
      return n.ahead === 0
        ? `Navbatingiz keyingi.\n${n.room}-xona eshigi oldida kuting.`
        : `Oldingizda ${n.ahead} kishi qoldi.\n${n.room}-xona eshigi oldida kuting.`;
    case "your_turn":
      return `Navbatingiz keldi, hozir kiring!\n${place}`;
    case "skipped":
      return `Siz chaqirilganda kelmadingiz, navbatingiz o\u2018tkazib yuborildi.\nRegistraturaga ayting, navbatga qaytarib qo\u2018yishadi.`;
    case "returned":
      return `Navbatingiz qaytarildi, siz keyingilardan birisiz.\n${place}`;
    case "cancelled":
      return `Navbatingiz bekor qilindi.\n(${n.number}-raqam, ${n.room}-xona)`;
    case "break":
      return `${n.doctorName} tanaffusda.\nNavbatingiz saqlanadi, xavotir olmang.`;
    case "resumed":
      return `${n.doctorName} qabulni davom ettirdi.\n${place}`;
    case "rate":
      return `Qabul tugadi. Sog\u2018 bo\u2018ling!\n${n.doctorName} qanday qaradi? Yulduz bilan baholang.`;
  }
}
