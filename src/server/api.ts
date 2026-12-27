// Mini app uchun API. Sahifa har so'rovda "X-Init-Data" sarlavhasini yuboradi,
// server uni tekshiradi va foydalanuvchi ID sini O'ZI aniqlaydi.
// Rol (bemor/shifokor/registratura/admin) QueueService ichida har amalda tekshiriladi.

import express, { type NextFunction, type Request, type Response } from "express";
import { AppError } from "../core/errors.js";
import type { QueueService } from "../core/queue.js";
import type { Notice } from "../core/types.js";
import { notifyAdminsAboutRequest, notifyDecision } from "../bot/bot.js";
import type { Notifier } from "../bot/notifier.js";
import { verifyInitData } from "./initData.js";

type Handler = (tg: number, body: any, req: Request) => Promise<unknown>;

export function createApp(opts: {
  q: QueueService;
  notifier: Notifier;
  botToken: string;
  publicDir: string;
}): express.Express {
  const { q, notifier, botToken } = opts;
  const app = express();
  app.disable("x-powered-by");
  // Oddiy so'rovlar kichik. Faqat rasm yuklanadigan yo'llarga kattaroq ruxsat.
  const smallJson = express.json({ limit: "20kb" });
  const photoJson = express.json({ limit: "500kb" });
  const PHOTO_PATHS = /^\/api\/(doctor\/photo|doctor\/request|admin\/doctors\/\d+\/photo)$/;
  app.use((req, res, next) => (PHOTO_PATHS.test(req.path) ? photoJson : smallJson)(req, res, next));

  // Tunnel ishlayaptimi, tekshirish uchun
  app.get("/health", (_req, res) => res.json({ service: "poliklinika", ok: true }));

  // Shifokor rasmi. <img> sarlavha yubora olmaydi, shuning uchun bu yo'l ochiq.
  // ?v= rasm almashganda o'zgaradi, shuning uchun telefon uni uzoq saqlasa bo'ladi.
  app.get("/photo/:id", async (req, res, next) => {
    try {
      const photo = await q.doctorPhoto(Number(req.params.id));
      if (!photo) {
        res.status(404).end();
        return;
      }
      res.set({
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      res.send(photo);
    } catch (err) {
      next(err);
    }
  });

  // Mini app fayllari. no-cache: yangilangan kod telefonda darrov ko'rinadi.
  app.use(express.static(opts.publicDir, { setHeaders: (res) => res.setHeader("Cache-Control", "no-cache") }));

  /** Xabarlarni orqada yuboramiz: javob bemorga kutmasdan qaytadi. */
  const send = (notices: Notice[]) => {
    if (notices.length) void notifier.sendNotices(notices);
  };

  const api = express.Router();

  // 1) Kim so'rayapti? Telegram imzosini tekshiramiz.
  api.use((req, res, next) => {
    const user = verifyInitData(String(req.header("x-init-data") ?? ""), botToken);
    if (!user) {
      res.status(401).json({ error: "NO_AUTH", message: "Ilovani Telegram bot orqali oching." });
      return;
    }
    res.locals.tg = user;
    next();
  });

  /** Har bir yo'lni bir xil tarzda yozish uchun yordamchi. */
  const route = (method: "get" | "post", path: string, handler: Handler) => {
    api[method](path, async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = method === "get" ? req.query : (req.body ?? {});
        res.json((await handler(res.locals.tg.id, body, req)) ?? { ok: true });
      } catch (err) {
        next(err);
      }
    });
  };
  const id = (req: Request) => Number(req.params.id);
  /** Yozilishda tanlangan xizmat, kun va vaqt */
  const booking = (b: any) => ({
    serviceId: b.serviceId ? Number(b.serviceId) : undefined,
    day: b.day ? String(b.day) : undefined,
    time: b.time ? String(b.time) : undefined,
  });

  // ---------- umumiy ----------
  route("get", "/me", async (tg) => {
    const user = await q.getUser(tg);
    if (!user) return { user: null };
    return {
      user,
      doctor: await q.myDoctorProfile(tg),
      request: await q.myDoctorRequest(tg),
      tickets: await q.myTickets(tg),
      rate: await q.pendingRatings(tg),
    };
  });
  route("post", "/register", (tg, b) => q.register(tg, { fullName: b.fullName, phone: b.phone }));
  route("get", "/departments", () => q.listDepartments());
  route("get", "/doctors", (_tg, b) => q.listDoctors(b.departmentId ? Number(b.departmentId) : undefined));

  // ---------- bemor ----------
  route("get", "/tickets", (tg) => q.myTickets(tg));
  route("get", "/services", (_tg, b) => q.listServices(b.departmentId ? Number(b.departmentId) : undefined));
  route("get", "/doctors/:id/booking", (_tg, b, req) =>
    q.bookingOptions(id(req), {
      serviceId: b.serviceId ? Number(b.serviceId) : undefined,
      day: b.day ? String(b.day) : undefined,
    }),
  );
  route("post", "/tickets", async (tg, b) => {
    const t = await q.takeTicket(tg, Number(b.doctorId), booking(b));
    send([q.bookedNotice(tg, t)]);
    return t;
  });
  route("post", "/tickets/:id/keep", (tg, _b, req) => q.keepOldTime(tg, id(req)));
  route("post", "/tickets/:id/minutes", async (tg, b, req) => send(await q.setTicketMinutes(tg, id(req), Number(b.minutes))));
  route("post", "/tickets/:id/cancel", async (tg, _b, req) => send(await q.cancelTicket(tg, id(req))));
  route("post", "/tickets/:id/rate", (tg, b, req) => q.rateVisit(tg, id(req), Number(b.stars)));

  // ---------- registratura ----------
  route("post", "/walkin", (tg, b) =>
    q.takeTicketForWalkIn(tg, Number(b.doctorId), { fullName: b.fullName, phone: b.phone, ...booking(b) }),
  );
  route("get", "/queue", (tg, b) => q.doctorQueue(tg, b.doctorId ? Number(b.doctorId) : undefined));
  route("post", "/tickets/:id/return", async (tg, _b, req) => send(await q.returnTicket(tg, id(req))));

  // ---------- shifokor ----------
  route("post", "/doctor/next", async (tg) => {
    const r = await q.callNext(tg);
    send(r.notices);
    return { current: r.current };
  });
  route("post", "/doctor/noshow", async (tg) => {
    const r = await q.markNoShow(tg);
    send(r.notices);
    return { skipped: r.skipped, current: r.current };
  });
  route("post", "/doctor/break", async (tg, b) => send(await q.setBreak(tg, Boolean(b.onBreak))));
  route("post", "/doctor/accepting", (tg, b) => q.setAccepting(tg, Number(b.doctorId), Boolean(b.accepting)));
  route("post", "/doctor/request", async (tg, b) => {
    const r = await q.requestDoctor(tg, {
      departmentId: Number(b.departmentId),
      room: String(b.room ?? ""),
      photo: b.photo ? String(b.photo) : undefined,
    });
    if (!r.approved) void notifyAdminsAboutRequest(q, notifier, r.request);
    return r;
  });
  route("post", "/doctor/schedule", (tg, b) => q.setSchedule(tg, b));
  route("post", "/admin/doctors/:id/schedule", (tg, b, req) => q.setSchedule(tg, b, id(req)));
  route("post", "/doctor/photo", async (tg, b) => ({ doctor: await q.setDoctorPhoto(tg, b.photo) }));

  // ---------- admin ----------
  route("get", "/admin/requests", (tg) => q.listDoctorRequests(tg));
  route("post", "/admin/requests/:id/approve", async (tg, _b, req) => {
    const r = await q.approveDoctor(tg, id(req));
    void notifyDecision(notifier, r, true);
  });
  route("post", "/admin/requests/:id/reject", async (tg, _b, req) => {
    const r = await q.rejectDoctor(tg, id(req));
    void notifyDecision(notifier, r, false);
  });
  route("post", "/admin/doctors", (tg, b) =>
    q.addDoctor(tg, { fullName: b.fullName, departmentId: Number(b.departmentId), room: String(b.room ?? "") }),
  );
  route("post", "/admin/doctors/:id/remove", (tg, _b, req) => q.removeDoctor(tg, id(req)));
  route("post", "/admin/doctors/:id/photo", async (tg, b, req) => ({ doctor: await q.setDoctorPhoto(tg, b.photo, id(req)) }));
  route("get", "/admin/staff", (tg) => q.listStaff(tg));
  route("post", "/admin/services", (tg, b) =>
    q.saveService(tg, {
      id: b.id ? Number(b.id) : undefined,
      departmentId: Number(b.departmentId),
      name: String(b.name ?? ""),
      minutes: Number(b.minutes),
    }),
  );
  route("post", "/admin/services/:id/remove", (tg, _b, req) => q.removeService(tg, id(req)));
  route("post", "/admin/find-user", (tg, b) => q.findUserByPhone(tg, String(b.phone ?? "")));
  route("post", "/admin/role", (tg, b) =>
    q.setRole(tg, {
      userId: Number(b.userId),
      role: b.role,
      doctorId: b.doctorId ? Number(b.doctorId) : undefined,
    }),
  );

  app.use("/api", api);

  // Xatolar: AppError foydalanuvchiga o'zbekcha matn bilan, boshqasi umumiy xabar bilan
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(400).json({ error: err.code, message: err.message });
      return;
    }
    if ((err as { type?: string })?.type === "entity.too.large") {
      res.status(413).json({ error: "TOO_LARGE", message: "Rasm juda katta. Boshqa rasm tanlang." });
      return;
    }
    console.error("Server xatosi:", err);
    res.status(500).json({ error: "SERVER", message: "Xatolik yuz berdi. Birozdan keyin qayta urinib ko\u2018ring." });
  });

  return app;
}
