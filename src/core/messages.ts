// Bot chatga yuboradigan xabarlar matni. Birinchi qator qalin chiqadi.

import type { Notice } from "./types.js";

export function noticeText(n: Notice): string {
  const place = `${n.doctorName}, ${n.room}-xona.`;
  switch (n.kind) {
    case "booked":
      return (
        `Siz yozildingiz \u2705\n` +
        `${n.dayLabel}, soat ${n.startAt}. ${place}\n` +
        `Klinikaga ${n.arriveBy} gacha keling: zalda uzoq kutmaysiz.\n` +
        `Qabuldan 1,5 soat oldin eslatib qo\u2018yamiz.`
      );
    case "remind":
      return (
        `Eslatma: bugun soat ${n.startAt} da qabulingiz bor\n` +
        `${place}\n` +
        `Klinikaga ${n.arriveBy} gacha yetib keling.`
      );
    case "earlier":
      return (
        `Xushxabar: navbatingiz ertaroq keldi!\n` +
        `Yangi vaqt: soat ${n.startAt} (avval ${n.oldStartAt} edi).\n` +
        `Klinikaga ${n.arriveBy} gacha yetib keling. ${place}\n` +
        `Ulgurmasangiz, pastdagi tugmani bosing: eski vaqtingiz o\u2018zingizda qoladi.`
      );
    case "later":
      return (
        `Qabulingiz biroz surildi\n` +
        `Shifokor oldingi bemor bilan cho\u2018zildi. Yangi vaqt: taxminan ${n.startAt} (avval ${n.oldStartAt} edi).\n` +
        `Shoshilmang: klinikaga ${n.arriveBy} gacha kelsangiz bo\u2018ladi.`
      );
    case "ready":
      return `Siz keyingisiz\n${n.room}-xona eshigi oldida bo\u2018ling.`;
    case "your_turn":
      return `Navbatingiz keldi, hozir kiring!\n${n.room}-xona. Raqamingiz ${n.number}.`;
    case "skipped":
      return `Siz chaqirilganda kelmadingiz, navbatingiz o\u2018tkazib yuborildi.\nRegistraturaga ayting, navbatga qaytarib qo\u2018yishadi.`;
    case "returned":
      return `Navbatingiz qaytarildi, siz keyingilardan birisiz.\n${place}`;
    case "cancelled":
      return `Yozilishingiz bekor qilindi.\n${place}`;
    case "break":
      return `${n.doctorName} tanaffusda.\nNavbatingiz saqlanadi, xavotir olmang.`;
    case "resumed":
      return `${n.doctorName} qabulni davom ettirdi.\n${place}`;
    case "rate":
      return `Qabul tugadi. Sog\u2018 bo\u2018ling!\n${n.doctorName} qanday qaradi? Yulduz bilan baholang.`;
  }
}
