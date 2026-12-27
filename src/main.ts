// Dasturning kirish nuqtasi: baza + API server + Telegram bot, hammasi bitta jarayonda.
// Ishga tushirish: npm start

import path from "node:path";
import { Bot } from "grammy";
import { config, webAppUrl } from "./config.js";
import { createPgliteDb } from "./db/pglite.js";
import { createPostgresDb } from "./db/postgres.js";
import { migrate } from "./db/schema.js";
import { QueueService } from "./core/queue.js";
import { Notifier } from "./bot/notifier.js";
import { setupBot } from "./bot/bot.js";
import { createApp } from "./server/api.js";
import { logToFile } from "./log.js";

async function main() {
  logToFile(path.join(config.dataDir, "bot.log"));

  // 1) Baza
  const db = config.databaseUrl
    ? createPostgresDb(config.databaseUrl)
    : await createPgliteDb(path.join(config.dataDir, "pgdata"));
  await migrate(db);
  console.log(config.databaseUrl ? "Baza: PostgreSQL" : "Baza: data/pgdata (PGlite)");

  // 2) Navbat mantiqi
  const q = new QueueService(db, { adminTelegramId: config.adminId });

  // 3) Bot va xabar yuboruvchi
  const bot = new Bot(config.botToken);
  const notifier = new Notifier(bot.api, webAppUrl);
  setupBot(bot, q, notifier, { adminConfigured: config.adminId !== null });

  // 4) Mini app uchun server (faqat shu kompyuterda ochiq; tashqariga tunnel orqali chiqadi)
  const app = createApp({ q, notifier, botToken: config.botToken, publicDir: config.publicDir });
  const server = app.listen(config.port, "127.0.0.1", () => {
    console.log(`Server: http://127.0.0.1:${config.port}`);
  });

  // 5) Chatdagi "menyu" tugmasini mini app manziliga moslab turamiz (tunnel manzili o'zgarishi mumkin)
  let menuUrl: string | null = null;
  const syncMenu = async () => {
    const url = webAppUrl();
    if (!url || url === menuUrl) return;
    try {
      await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Navbat", web_app: { url } } });
      menuUrl = url;
      console.log(`Mini app: ${url}`);
    } catch (err) {
      console.warn("Menyu tugmasi o'rnatilmadi:", (err as Error).message);
    }
  };
  await syncMenu();
  const timer = setInterval(syncMenu, 15_000);

  // 6) Har daqiqa: jadvalni moslash va xabarlar (eslatma, "ertaroq keldi", "surildi", "siz keyingisiz")
  const ticker = setInterval(async () => {
    try {
      await notifier.sendNotices(await q.tick());
    } catch (err) {
      console.warn("Vaqt tekshiruvi xatosi:", (err as Error).message);
    }
  }, 60_000);

  // To'xtatilganda hammasini tartib bilan yopamiz (bazani buzmaslik uchun)
  const stop = async () => {
    clearInterval(timer);
    clearInterval(ticker);
    await bot.stop();
    server.close();
    await db.close();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  await bot.api.setMyCommands([
    { command: "start", description: "Navbat olish" },
    { command: "shifokor", description: "Shifokor sifatida ro\u2018yxatdan o\u2018tish" },
  ]);
  await bot.start({
    drop_pending_updates: false,
    onStart: (me) => console.log(`Bot ishga tushdi: @${me.username}`),
  });
}

main().catch((err) => {
  console.error("Ishga tushmadi:", err);
  process.exit(1);
});
