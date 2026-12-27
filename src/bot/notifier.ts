// Bemorlarga va xodimlarga chatga xabar yuborish.
// Har xabar ostida "Navbatimni ochish" tugmasi bo'ladi: u mini app'ni ochadi.

import type { Api } from "grammy";
import { InlineKeyboard } from "grammy";
import { noticeText } from "../core/messages.js";
import type { Notice } from "../core/types.js";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Birinchi qatorni qalin qiladi (dizayndagidek). */
function boldFirstLine(text: string): string {
  const [first, ...rest] = text.split("\n");
  return [`<b>${escapeHtml(first)}</b>`, ...rest.map(escapeHtml)].join("\n");
}

/** Qabuldan keyin: 1 dan 5 gacha yulduz tugmalari. Bosilsa bot "rate:<navbat>:<yulduz>" oladi. */
export function starButtons(ticketId: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (let stars = 1; stars <= 5; stars++) keyboard.text(`${stars} \u2B50`, `rate:${ticketId}:${stars}`);
  return keyboard;
}

/** "Ertaroq keling" xabari ostida: bemor ulgurmasa, eski vaqtiga qaytaradi. */
export function keepOldButton(ticketId: number, oldStartAt: string): InlineKeyboard {
  return new InlineKeyboard().text(`Ulgurmayman, ${oldStartAt} da kelaman`, `keep:${ticketId}`);
}

export class Notifier {
  constructor(
    private readonly api: Api,
    private readonly getWebAppUrl: () => string | null,
  ) {}

  /** Mini app manzili (tunnel hali tayyor bo'lmasa null). */
  url(): string | null {
    return this.getWebAppUrl();
  }

  /** Mini app'ni ochadigan tugma (manzil hali tayyor bo'lmasa, tugmasiz). */
  openButton(text = "Navbatimni ochish", query = ""): InlineKeyboard | undefined {
    const url = this.getWebAppUrl();
    return url ? new InlineKeyboard().webApp(text, url + query) : undefined;
  }

  async sendNotices(notices: Notice[]): Promise<void> {
    for (const n of notices) {
      let buttons: InlineKeyboard | undefined;
      if (n.kind === "rate") buttons = starButtons(n.ticketId);
      else if (n.kind === "earlier") buttons = keepOldButton(n.ticketId, n.oldStartAt ?? "");
      else buttons = this.openButton();
      await this.send(n.telegramId, boldFirstLine(noticeText(n)), buttons);
    }
  }

  /** text HTML ko'rinishida (kerakli joylari escapeHtml qilingan bo'lishi kerak). */
  async send(chatId: number, text: string, button: InlineKeyboard | undefined = this.openButton()): Promise<void> {
    try {
      await this.api.sendMessage(chatId, text, { parse_mode: "HTML", reply_markup: button });
    } catch (err) {
      // Bemor botni bloklagan bo'lishi mumkin: navbat baribir ishlayveradi
      console.warn(`Xabar yuborilmadi (${chatId}):`, (err as Error).message);
    }
  }
}
