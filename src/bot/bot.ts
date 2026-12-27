// Telegram chat qismi. Bu yerda faqat kirish, xabarlar va admin tasdiqlash tugmalari bor.
// Navbat olish, shifokor ekrani va boshqa hamma ish mini app'da (public/ papkasi).

import { Bot, InlineKeyboard } from "grammy";
import { AppError } from "../core/errors.js";
import type { QueueService } from "../core/queue.js";
import type { DoctorRequest } from "../core/types.js";
import { escapeHtml, type Notifier } from "./notifier.js";

export function setupBot(
  bot: Bot,
  q: QueueService,
  notifier: Notifier,
  opts: { adminConfigured: boolean },
): void {
  const notReady = "Ilova hozir ishga tushyapti. Bir daqiqadan keyin /start ni qayta bosing.";

  bot.command("start", async (ctx) => {
    console.log(`/start: ${ctx.from?.id} ${ctx.from?.first_name ?? ""}`);
    const url = notifier.url();
    if (!url) return ctx.reply(notReady);
    const keyboard = new InlineKeyboard()
      .webApp("Navbat olish", url)
      .row()
      .webApp("\u{1F468}\u200D\u2695\uFE0F Men shifokorman", url + "?r=shifokor");

    let text =
      "<b>Assalomu alaykum!</b>\n" +
      "Shifokorga navbatni shu yerdan olasiz. Zalda kutib o\u2018tirmaysiz.\n\n" +
      "Pastdagi tugmani bosing.";
    if (!opts.adminConfigured && ctx.from) {
      text +=
        `\n\n\u2699\uFE0F Sozlash uchun: sizning Telegram ID raqamingiz <code>${ctx.from.id}</code>. ` +
        "Uni .env faylidagi ADMIN_ID ga yozsangiz, siz admin bo\u2018lasiz.";
    }
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
  });

  bot.command("shifokor", async (ctx) => {
    const button = notifier.openButton("Shifokor sifatida ro\u2018yxatdan o\u2018tish", "?r=shifokor");
    if (!button) return ctx.reply(notReady);
    await ctx.reply(
      "Shifokorlar uchun: ism, bo\u2018lim va xonangizni yozasiz. Admin tasdiqlagach, navbatingizni boshqarasiz.",
      { reply_markup: button },
    );
  });

  bot.command("id", (ctx) => ctx.reply(`Sizning Telegram ID: ${ctx.from?.id}`));

  // Admin chatda arizani tasdiqlaydi yoki rad etadi
  bot.callbackQuery(/^(approve|reject):(\d+)$/, async (ctx) => {
    const [, action, id] = ctx.match;
    try {
      const request =
        action === "approve"
          ? await q.approveDoctor(ctx.from.id, Number(id))
          : await q.rejectDoctor(ctx.from.id, Number(id));
      await ctx.editMessageText(
        `${requestText(request)}\n\n${action === "approve" ? "\u2705 Tasdiqlandi" : "\u274C Rad etildi"}`,
        { parse_mode: "HTML" },
      );
      await notifyDecision(notifier, request, action === "approve");
      await ctx.answerCallbackQuery();
    } catch (err) {
      const message = err instanceof AppError ? err.message : "Xatolik yuz berdi.";
      await ctx.answerCallbackQuery({ text: message, show_alert: true });
    }
  });

  // Bemor qabuldan keyin yulduz bosdi
  bot.callbackQuery(/^rate:(\d+):([1-5])$/, async (ctx) => {
    const [, ticketId, stars] = ctx.match;
    try {
      const r = await q.rateVisit(ctx.from.id, Number(ticketId), Number(stars));
      await ctx.editMessageText(
        `<b>Rahmat!</b>\n${escapeHtml(r.doctorName)}ga ${"\u2B50".repeat(r.stars)} qo\u2018ydingiz.`,
        { parse_mode: "HTML" },
      );
      await ctx.answerCallbackQuery({ text: "Bahoingiz saqlandi." });
    } catch (err) {
      const message = err instanceof AppError ? err.message : "Xatolik yuz berdi.";
      await ctx.answerCallbackQuery({ text: message, show_alert: true });
    }
  });

  // "Navbatingiz ertaroq keldi" xabarida bemor "Ulgurmayman" bosdi
  bot.callbackQuery(/^keep:(\d+)$/, async (ctx) => {
    try {
      const t = await q.keepOldTime(ctx.from.id, Number(ctx.match[1]));
      await ctx.editMessageText(
        `<b>Yaxshi, eski vaqtingiz qoldi: soat ${t.startAt}.</b>\nKlinikaga ${t.arriveBy} gacha keling. ${escapeHtml(t.doctorName)}, ${escapeHtml(t.room)}-xona.`,
        { parse_mode: "HTML", reply_markup: notifier.openButton() },
      );
      await ctx.answerCallbackQuery({ text: "Eski vaqtingiz saqlandi." });
    } catch (err) {
      const message = err instanceof AppError ? err.message : "Xatolik yuz berdi.";
      await ctx.answerCallbackQuery({ text: message, show_alert: true });
    }
  });

  // Boshqa har qanday xabarga: ilovani ochish tugmasi
  bot.on("message", async (ctx) => {
    const open = notifier.openButton("Ilovani ochish");
    if (!open) return ctx.reply(notReady);
    await ctx.reply("Navbat olish va ko\u2018rish uchun ilovani oching.", { reply_markup: open });
  });

  bot.catch((err) => console.error("Bot xatosi:", err.error));
}

function requestText(r: DoctorRequest): string {
  return (
    "<b>Yangi shifokor arizasi</b>\n" +
    `${escapeHtml(r.fullName)}\n` +
    `${escapeHtml(r.departmentName)}, ${escapeHtml(r.room)}-xona\n` +
    `Telefon: ${escapeHtml(r.phone ?? "yo\u2018q")}`
  );
}

/** Yangi ariza haqida hamma adminlarga xabar (tasdiqlash tugmalari bilan). */
export async function notifyAdminsAboutRequest(q: QueueService, notifier: Notifier, r: DoctorRequest) {
  const keyboard = new InlineKeyboard()
    .text("\u2705 Tasdiqlash", `approve:${r.id}`)
    .text("\u274C Rad etish", `reject:${r.id}`);
  for (const adminId of await q.adminTelegramIds()) {
    await notifier.send(adminId, requestText(r), keyboard);
  }
}

/** Shifokorga: arizasi tasdiqlandi yoki rad etildi. */
export async function notifyDecision(notifier: Notifier, r: DoctorRequest, approved: boolean) {
  if (approved) {
    await notifier.send(
      r.telegramId,
      `<b>Siz shifokor sifatida tasdiqlandingiz!</b>\n${escapeHtml(r.departmentName)}, ${escapeHtml(r.room)}-xona.\nIlovani ochib, navbatingizni boshqaring.`,
      notifier.openButton("Navbatimni boshqarish"),
    );
  } else {
    await notifier.send(
      r.telegramId,
      "<b>Shifokor arizangiz rad etildi.</b>\nSavol bo\u2018lsa, klinika adminiga murojaat qiling.",
    );
  }
}
