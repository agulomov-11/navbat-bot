import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, DOC_A, DOC_B, REG, setup, type Env } from "./helpers.js";
import { AppError } from "../src/core/errors.js";
import { noticeText } from "../src/core/messages.js";

let env: Env;
beforeEach(async () => {
  env = await setup();
});
afterEach(async () => {
  await env.db.close();
});

/** Xato kodini tekshirish uchun qulay yordamchi. */
async function errorCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
  throw new Error("Xato kutilgan edi, lekin bo'lmadi");
}

describe("navbat raqami", () => {
  it("har shifokorda 1 dan boshlanadi", async () => {
    const { q, doctorA, doctorB, patient } = env;
    const p1 = await patient(1001);
    const p2 = await patient(1002);
    expect((await q.takeTicket(p1, doctorA)).number).toBe(1);
    expect((await q.takeTicket(p2, doctorA)).number).toBe(2);
    expect((await q.takeTicket(p1, doctorB)).number).toBe(1);
  });

  it("ertasi kuni yana 1 dan boshlanadi (Toshkent vaqti bilan)", async () => {
    const { q, doctorA, patient, clock } = env;
    const p1 = await patient(1001);
    const p2 = await patient(1002);
    await q.takeTicket(p1, doctorA);
    await q.takeTicket(p2, doctorA);

    // UTC 19:30 = Toshkentda ertasi kun 00:30
    clock.now = new Date("2026-12-24T19:30:00Z");
    expect(q.today()).toBe("2026-12-25");
    expect((await q.takeTicket(p1, doctorA)).number).toBe(1);
  });

  it("bir vaqtda 50 kishi bossa ham raqamlar takrorlanmaydi", async () => {
    const { q, db, doctorA, patient } = env;
    // 50 kishi bir kunga sig'ishi uchun: bitta bemorga 5 daqiqa
    await db.query(`UPDATE services SET minutes = 5`);
    const ids = await Promise.all(Array.from({ length: 50 }, (_, i) => patient(2000 + i)));
    const tickets = await Promise.all(ids.map((id) => q.takeTicket(id, doctorA)));
    const numbers = tickets.map((t) => t.number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it("oldida necha kishi borligini to'g'ri ko'rsatadi", async () => {
    const { q, doctorA, patient } = env;
    for (let i = 0; i < 6; i++) await q.takeTicket(await patient(3000 + i), doctorA);
    const me = await q.takeTicket(await patient(3100), doctorA);
    expect(me.number).toBe(7);
    expect(me.ahead).toBe(6);
    expect(me.room).toBe("12");
    expect(me.doctorName).toBe("Karimova Dilnoza");
  });
});

describe("bemor", () => {
  it("bitta shifokorga bir vaqtda faqat bitta navbat oladi", async () => {
    const { q, doctorA, doctorB, patient } = env;
    const p = await patient(1001);
    await q.takeTicket(p, doctorA);
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("ALREADY_IN_QUEUE");
    // boshqa shifokorga olsa bo'ladi
    expect((await q.takeTicket(p, doctorB)).number).toBe(1);
    expect(await q.myTickets(p)).toHaveLength(2);
  });

  it("bir vaqtda ikki marta bossa ham bitta navbat beriladi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(1001);
    const results = await Promise.allSettled([q.takeTicket(p, doctorA), q.takeTicket(p, doctorA)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("bekor qilgandan keyin yangi navbat oladi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(1001);
    const t = await q.takeTicket(p, doctorA);
    await q.cancelTicket(p, t.id);
    expect(await q.myTickets(p)).toHaveLength(0);
    expect((await q.takeTicket(p, doctorA)).number).toBe(2);
  });

  it("boshqa odamning navbatini bekor qila olmaydi", async () => {
    const { q, doctorA, patient } = env;
    const p1 = await patient(1001);
    const p2 = await patient(1002);
    const t = await q.takeTicket(p1, doctorA);
    expect(await errorCode(q.cancelTicket(p2, t.id))).toBe("FORBIDDEN");
  });

  it("ro'yxatdan o'tmagan odam navbat ololmaydi", async () => {
    const { q, doctorA } = env;
    expect(await errorCode(q.takeTicket(999999, doctorA))).toBe("NOT_REGISTERED");
  });

  it("noto'g'ri telefon yoki ismni qabul qilmaydi", async () => {
    const { q } = env;
    expect(await errorCode(q.register(5001, { fullName: "Ali Valiyev", phone: "123" }))).toBe("BAD_INPUT");
    expect(await errorCode(q.register(5001, { fullName: " ", phone: "905550123" }))).toBe("BAD_INPUT");
    const u = await q.register(5001, { fullName: "  Ali   Valiyev ", phone: "+998 (90) 555-01-23" });
    expect(u.fullName).toBe("Ali Valiyev");
    expect(u.phone).toBe("+998905550123");
    expect(u.role).toBe("bemor");
  });
});

describe("shifokor", () => {
  it("Keyingisi: navbat bilan chaqiradi va xabar tayyorlaydi", async () => {
    const { q, doctorA, patient } = env;
    const ps = [];
    for (let i = 0; i < 6; i++) {
      const p = await patient(4000 + i);
      await q.takeTicket(p, doctorA);
      ps.push(p);
    }

    const r1 = await q.callNext(DOC_A);
    expect(r1.current?.number).toBe(1);
    expect(r1.notices.find((n) => n.kind === "your_turn")?.telegramId).toBe(ps[0]);

    const r2 = await q.callNext(DOC_A);
    expect(r2.current?.number).toBe(2);

    const queue = await q.doctorQueue(DOC_A);
    expect(queue.current?.number).toBe(2);
    expect(queue.waiting.map((t) => t.number)).toEqual([3, 4, 5, 6]);
  });

  it("xabarlar takror yuborilmaydi", async () => {
    const { q, doctorA, patient, clock } = env;
    for (let i = 0; i < 6; i++) await q.takeTicket(await patient(4000 + i), doctorA);

    // Har 20 daqiqada bitta bemor; orada har daqiqalik tekshiruv ishlaydi
    const all = [];
    for (let i = 0; i < 6; i++) {
      all.push(...(await q.callNext(DOC_A)).notices);
      for (let m = 0; m < 20; m += 5) {
        clock.now = new Date(clock.now.getTime() + 5 * 60_000);
        all.push(...(await q.tick()));
      }
    }
    const byKey = all.map((n) => `${n.number}:${n.kind}`);
    expect(new Set(byKey).size).toBe(byKey.length);
    // 6-raqam: avval "siz keyingisiz", keyin "hozir kiring"
    expect(all.filter((n) => n.number === 6).map((n) => n.kind)).toEqual(["ready", "your_turn"]);
  });

  it("navbat bo'sh bo'lsa, Keyingisi hech kimni chaqirmaydi", async () => {
    const r = await env.q.callNext(DOC_A);
    expect(r.current).toBeNull();
  });

  it("Kelmadi: o'tkazib yuboradi, keyingisini chaqiradi, darrov qaytarsa bo'ladi", async () => {
    const { q, doctorA, patient } = env;
    const p1 = await patient(1001);
    const p2 = await patient(1002);
    const p3 = await patient(1003);
    for (const p of [p1, p2, p3]) await q.takeTicket(p, doctorA);

    await q.callNext(DOC_A); // 1 ichkarida
    const r = await q.markNoShow(DOC_A);
    expect(r.skipped.number).toBe(1);
    expect(r.current?.number).toBe(2);
    expect(r.notices.find((n) => n.kind === "skipped")?.telegramId).toBe(p1);

    const mine = await q.myTickets(p1);
    expect(mine[0].status).toBe("no_show");

    // Shifokor "Qaytarish" bosdi: 1 navbatga qaytadi va keyingi bo'lib chaqiriladi
    const back = await q.returnTicket(DOC_A, r.skipped.id);
    expect(back.find((n) => n.kind === "returned")?.telegramId).toBe(p1);
    const queue = await q.doctorQueue(DOC_A);
    expect(queue.waiting.map((t) => t.number)).toEqual([1, 3]);
    expect((await q.callNext(DOC_A)).current?.number).toBe(1);
  });

  it("boshqa shifokorning bemorini qaytara olmaydi", async () => {
    const { q, doctorA, patient } = env;
    await q.takeTicket(await patient(1001), doctorA);
    await q.callNext(DOC_A);
    const { skipped } = await q.markNoShow(DOC_A);
    expect(await errorCode(q.returnTicket(DOC_B, skipped.id))).toBe("FORBIDDEN");
  });

  it("xonada hech kim bo'lmasa, Kelmadi xato beradi", async () => {
    expect(await errorCode(env.q.markNoShow(DOC_A))).toBe("NOTHING_TO_DO");
  });

  it("faqat o'z navbatini ko'radi va boshqaradi", async () => {
    const { q, doctorB, patient } = env;
    expect(await errorCode(q.doctorQueue(DOC_A, doctorB))).toBe("FORBIDDEN");
    // bemor shifokor tugmalarini bosa olmaydi
    const p = await patient(1001);
    expect(await errorCode(q.callNext(p))).toBe("FORBIDDEN");
    expect(await errorCode(q.doctorQueue(p))).toBe("FORBIDDEN");
  });

  it("Tanaffus: kutayotganlarga xabar, yangi navbat yopiq", async () => {
    const { q, doctorA, patient } = env;
    const p1 = await patient(1001);
    const p2 = await patient(1002);
    await q.takeTicket(p1, doctorA);
    await q.takeTicket(p2, doctorA);
    await q.callNext(DOC_A);

    const notices = await q.setBreak(DOC_A, true);
    expect(notices.map((n) => [n.telegramId, n.kind])).toEqual([[p2, "break"]]);
    expect((await q.myTickets(p2))[0].doctorOnBreak).toBe(true);

    const p3 = await patient(1003);
    expect(await errorCode(q.takeTicket(p3, doctorA))).toBe("DOCTOR_ON_BREAK");
    expect(await errorCode(q.takeTicketForWalkIn(REG, doctorA, { fullName: "Hasan Tursunov" }))).toBe(
      "DOCTOR_ON_BREAK",
    );

    // ikki marta bossa, xabar qayta ketmaydi
    expect(await q.setBreak(DOC_A, true)).toEqual([]);

    const resumed = await q.setBreak(DOC_A, false);
    expect(resumed.map((n) => n.kind)).toEqual(["resumed"]);
    expect((await q.takeTicket(p3, doctorA)).number).toBe(3);
  });

  it("Bugun qabul yo'q bo'lsa, navbat berilmaydi", async () => {
    const { q, doctorA, doctorB, patient } = env;
    await q.setAccepting(DOC_A, doctorA, false);
    expect(await errorCode(q.takeTicket(await patient(1001), doctorA))).toBe("DOCTOR_NOT_ACCEPTING");
    expect(await errorCode(q.setAccepting(DOC_A, doctorB, false))).toBe("FORBIDDEN");
    const list = await q.listDoctors();
    expect(list.find((d) => d.id === doctorA)?.accepting).toBe(false);
  });
});

describe("registratura", () => {
  it("telefoni yo'q bemorga navbat yozadi", async () => {
    const { q, doctorA, patient } = env;
    await q.takeTicket(await patient(1001), doctorA);
    await q.takeTicket(await patient(1002), doctorA);
    const t = await q.takeTicketForWalkIn(REG, doctorA, { fullName: "Hasan Tursunov" });
    expect(t).toMatchObject({ number: 3, ahead: 2, patientName: "Hasan Tursunov", patientPhone: null, userId: null });

    const queue = await q.doctorQueue(REG, doctorA);
    expect(queue.waiting.at(-1)?.patientName).toBe("Hasan Tursunov");
  });

  it("telefonsiz bemorga xabar yuborilmaydi, lekin navbat to'g'ri yuradi", async () => {
    const { q, doctorA } = env;
    await q.takeTicketForWalkIn(REG, doctorA, { fullName: "Hasan Tursunov" });
    const r = await q.callNext(DOC_A);
    expect(r.current?.patientName).toBe("Hasan Tursunov");
    expect(r.notices).toEqual([]);
  });

  it("istalgan navbatni bekor qiladi, bemorga xabar boradi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(1001);
    const t = await q.takeTicket(p, doctorA);
    const notices = await q.cancelTicket(REG, t.id);
    expect(notices.map((n) => [n.telegramId, n.kind])).toEqual([[p, "cancelled"]]);
  });

  it("keyin kelgan bemorni qaytaradi", async () => {
    const { q, doctorA, patient } = env;
    await q.takeTicket(await patient(1001), doctorA);
    await q.takeTicket(await patient(1002), doctorA);
    await q.callNext(DOC_A);
    const { skipped } = await q.markNoShow(DOC_A);
    await q.callNext(DOC_A); // 2 ham qabul qilindi

    await q.returnTicket(REG, skipped.id);
    expect((await q.callNext(DOC_A)).current?.number).toBe(1);
  });

  it("kechagi navbatni qaytarib bo'lmaydi", async () => {
    const { q, doctorA, patient, clock } = env;
    await q.takeTicket(await patient(1001), doctorA);
    await q.callNext(DOC_A);
    const { skipped } = await q.markNoShow(DOC_A);
    clock.now = new Date("2026-12-25T05:00:00Z");
    expect(await errorCode(q.returnTicket(REG, skipped.id))).toBe("NOTHING_TO_DO");
  });

  it("bemor registratura ishini qila olmaydi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(1001);
    expect(await errorCode(q.takeTicketForWalkIn(p, doctorA, { fullName: "Kimdir Boshqa" }))).toBe("FORBIDDEN");
    expect(await errorCode(q.doctorQueue(p, doctorA))).toBe("FORBIDDEN");
  });

  it("hamma shifokorlar ro'yxatida kutayotganlar va ichkaridagi raqam ko'rinadi", async () => {
    const { q, doctorA, patient } = env;
    for (let i = 0; i < 4; i++) await q.takeTicket(await patient(6000 + i), doctorA);
    await q.callNext(DOC_A);
    const a = (await q.listDoctors()).find((d) => d.id === doctorA)!;
    expect(a.waiting).toBe(3);
    expect(a.current).toBe(1);
  });
});

describe("admin va rollar", () => {
  it("ADMIN_ID dagi odam doim admin", async () => {
    expect((await env.q.getUser(ADMIN))?.role).toBe("admin");
  });

  it("faqat admin rol beradi va shifokor qo'shadi", async () => {
    const { q, patient } = env;
    const p = await patient(1001);
    const target = await q.register(1002, { fullName: "Jamshid Ergashev", phone: "905550789" });
    expect(await errorCode(q.setRole(p, { userId: target.id, role: "admin" }))).toBe("FORBIDDEN");
    expect(await errorCode(q.setRole(REG, { userId: target.id, role: "registratura" }))).toBe("FORBIDDEN");
    expect(await errorCode(q.addDoctor(DOC_A, { fullName: "Yangi Shifokor", departmentId: 1, room: "8" }))).toBe(
      "FORBIDDEN",
    );
  });

  it("xodimni telefon bo'yicha topib, shifokor qiladi", async () => {
    const { q } = env;
    await q.register(1002, { fullName: "Jamshid Ergashev", phone: "905550789" });
    const ortoped = (await q.listDepartments()).find((d) => d.name === "Ortoped")!;
    const doc = await q.addDoctor(ADMIN, { fullName: "Jamshid Ergashev", departmentId: ortoped.id, room: "8" });

    const found = await q.findUserByPhone(ADMIN, "+998 90 555 07 89");
    expect(found.role).toBe("bemor");
    const updated = await q.setRole(ADMIN, { userId: found.id, role: "shifokor", doctorId: doc.id });
    expect(updated.role).toBe("shifokor");
    expect((await q.myDoctor(1002)).room).toBe("8");

    // Rolini bemorga qaytarsa, shifokor tugmalari ishlamaydi
    await q.setRole(ADMIN, { userId: found.id, role: "bemor" });
    expect(await errorCode(q.callNext(1002))).toBe("FORBIDDEN");
  });

  it("bitta shifokor profiliga ikki xodim ulanmaydi", async () => {
    const { q, doctorA } = env;
    const u = await q.register(1002, { fullName: "Boshqa Odam", phone: "905550790" });
    expect(await errorCode(q.setRole(ADMIN, { userId: u.id, role: "shifokor", doctorId: doctorA }))).toBe(
      "BAD_INPUT",
    );
  });

  it("ro'yxatdan o'tmagan raqamni topa olmaydi", async () => {
    expect(await errorCode(env.q.findUserByPhone(ADMIN, "901112233"))).toBe("NOT_FOUND");
  });

  it("bosh admin o'zini admin rolidan ololmaydi", async () => {
    const admin = (await env.q.getUser(ADMIN))!;
    expect(await errorCode(env.q.setRole(ADMIN, { userId: admin.id, role: "bemor" }))).toBe("FORBIDDEN");
  });

  it("olib tashlangan shifokor ro'yxatda ko'rinmaydi", async () => {
    const { q, doctorB } = env;
    await q.removeDoctor(ADMIN, doctorB);
    expect((await q.listDoctors()).map((d) => d.id)).not.toContain(doctorB);
    expect(await errorCode(q.callNext(DOC_B))).toBe("FORBIDDEN");
  });

  it("xodimlar ro'yxati", async () => {
    const staff = await env.q.listStaff(ADMIN);
    expect(staff.map((s) => s.role).sort()).toEqual(["admin", "registratura", "shifokor", "shifokor"]);
  });
});

describe("shifokor o'zi ro'yxatdan o'tadi", () => {
  it("ariza beradi, admin tasdiqlagach navbat boshqaradi", async () => {
    const { q, patient } = env;
    const tg = await patient(7001, "Jamshid Ergashev");
    const ortoped = (await q.listDepartments()).find((d) => d.name === "Ortoped")!;

    const { request, approved } = await q.requestDoctor(tg, { departmentId: ortoped.id, room: "8-xona" });
    expect(approved).toBe(false);
    expect(request).toMatchObject({ fullName: "Jamshid Ergashev", room: "8", departmentName: "Ortoped" });

    // Tasdiqlanmaguncha: ro'yxatda yo'q, shifokor tugmalari ishlamaydi
    expect((await q.listDoctors()).map((d) => d.fullName)).not.toContain("Jamshid Ergashev");
    expect(await errorCode(q.callNext(tg))).toBe("FORBIDDEN");
    expect((await q.myDoctorRequest(tg))?.id).toBe(request.id);
    expect((await q.listDoctorRequests(ADMIN)).map((r) => r.id)).toEqual([request.id]);

    // Faqat admin tasdiqlaydi
    expect(await errorCode(q.approveDoctor(REG, request.id))).toBe("FORBIDDEN");
    await q.approveDoctor(ADMIN, request.id);
    expect((await q.getUser(tg))?.role).toBe("shifokor");
    expect((await q.myDoctorProfile(tg))?.room).toBe("8");
    expect(await q.myDoctorRequest(tg)).toBeNull();

    const p = await patient(7002);
    await q.takeTicket(p, request.id);
    expect((await q.callNext(tg)).current?.number).toBe(1);

    // Ikkinchi marta tasdiqlab bo'lmaydi
    expect(await errorCode(q.approveDoctor(ADMIN, request.id))).toBe("NOTHING_TO_DO");
  });

  it("rad etilsa, ariza o'chadi va bemor bo'lib qoladi", async () => {
    const { q, patient } = env;
    const tg = await patient(7001);
    const { request } = await q.requestDoctor(tg, { departmentId: 1, room: "5" });
    await q.rejectDoctor(ADMIN, request.id);
    expect(await q.myDoctorRequest(tg)).toBeNull();
    expect((await q.getUser(tg))?.role).toBe("bemor");
  });

  it("qayta ariza bersa, eski arizasi yangilanadi", async () => {
    const { q, patient } = env;
    const tg = await patient(7001);
    const first = await q.requestDoctor(tg, { departmentId: 1, room: "5" });
    const second = await q.requestDoctor(tg, { departmentId: 2, room: "6" });
    expect(second.request.id).toBe(first.request.id);
    expect(second.request.room).toBe("6");
    expect(await q.listDoctorRequests(ADMIN)).toHaveLength(1);
  });

  it("admin o'zi shifokor bo'lsa, darrov tasdiqlanadi va admin bo'lib qoladi", async () => {
    const { q, patient } = env;
    const { approved, request } = await q.requestDoctor(ADMIN, { departmentId: 1, room: "1" });
    expect(approved).toBe(true);
    expect((await q.getUser(ADMIN))?.role).toBe("admin");
    const p = await patient(7002);
    await q.takeTicket(p, request.id);
    expect((await q.callNext(ADMIN)).current?.number).toBe(1);
    expect((await q.doctorQueue(ADMIN)).doctor.id).toBe(request.id);
  });

  it("registratura xodimi shifokor arizasi bera olmaydi", async () => {
    expect(await errorCode(env.q.requestDoctor(REG, { departmentId: 1, room: "1" }))).toBe("BAD_INPUT");
  });
});

describe("yuklama", () => {
  it("100 shifokor va 3000 navbat", async () => {
    const { q, db } = env;
    const ids: number[] = [];
    const deps = await q.listDepartments();
    for (let i = 0; i < 100; i++) {
      const departmentId = deps[i % deps.length].id;
      const d = await q.addDoctor(ADMIN, { fullName: `Shifokor ${i}`, departmentId, room: `${i + 1}` });
      ids.push(d.id);
    }
    // Har shifokorga Telegram ulangan (xodim) va 30 kishi sig'sin: bitta bemorga 5 daqiqa
    await db.query(
      `INSERT INTO users (telegram_id, full_name, role) SELECT 900000 + g, 'Shifokor ' || g, 'shifokor' FROM generate_series(1, 100) g`,
    );
    await db.query(`UPDATE services SET minutes = 5`);
    await db.query(
      `UPDATE doctors d SET user_id = u.id
         FROM users u WHERE u.telegram_id = 900000 + (SELECT count(*) FROM doctors x WHERE x.id <= d.id AND x.full_name LIKE 'Shifokor %')
          AND d.full_name LIKE 'Shifokor %'`,
    );
    // 3000 bemorni to'g'ridan-to'g'ri bazaga yozamiz (tezroq bo'lishi uchun)
    await db.query(
      `INSERT INTO users (telegram_id, full_name, phone)
       SELECT 100000 + g, 'Bemor ' || g, '+99890' || lpad(g::text, 7, '0') FROM generate_series(1, 3000) g`,
    );
    const started = Date.now();
    await Promise.all(
      Array.from({ length: 3000 }, (_, i) => q.takeTicket(100001 + i, ids[i % 100])),
    );
    const list = await q.listDoctors();
    const total = list.filter((d) => ids.includes(d.id)).reduce((s, d) => s + d.waiting, 0);
    expect(total).toBe(3000);
    const { rows } = await db.query(
      `SELECT doctor_id, count(*)::int AS n, max(number) AS mx FROM tickets GROUP BY doctor_id`,
    );
    for (const r of rows) expect(r.mx).toBe(r.n); // raqamlar 1..n, bo'shliqsiz
    console.log(`3000 ta navbat: ${Date.now() - started} ms`);
  }, 120_000);
});

describe("xabar matnlari", () => {
  it("dizayndagi matnlarga mos", () => {
    const base = { telegramId: 1, ticketId: 1, number: 24, room: "12", doctorName: "Karimova Dilnoza", ahead: 0 };
    const time = { startAt: "10:40", arriveBy: "10:10", oldStartAt: "11:20", dayLabel: "Ertaga" };
    expect(noticeText({ ...base, ...time, kind: "booked" })).toBe(
      "Siz yozildingiz \u2705\nErtaga, soat 10:40. Karimova Dilnoza, 12-xona.\n" +
        "Klinikaga 10:10 gacha keling: zalda uzoq kutmaysiz.\nQabuldan 1,5 soat oldin eslatib qo\u2018yamiz.",
    );
    expect(noticeText({ ...base, ...time, kind: "earlier" })).toContain("Yangi vaqt: soat 10:40 (avval 11:20 edi)");
    expect(noticeText({ ...base, ...time, kind: "later" })).toContain("Shoshilmang: klinikaga 10:10 gacha");
    expect(noticeText({ ...base, ...time, kind: "remind" })).toBe(
      "Eslatma: bugun soat 10:40 da qabulingiz bor\nKarimova Dilnoza, 12-xona.\nKlinikaga 10:10 gacha yetib keling.",
    );
    expect(noticeText({ ...base, kind: "your_turn" })).toBe("Navbatingiz keldi, hozir kiring!\n12-xona. Raqamingiz 24.");
  });
});

describe("maxfiylik", () => {
  it("bazada kasallik yoki tashxis uchun ustun yo'q", async () => {
    const { rows } = await env.db.query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const cols = rows.map((r: any) => String(r.column_name));
    for (const bad of ["diagnosis", "tashxis", "kasallik", "disease", "complaint", "shikoyat"]) {
      expect(cols.some((c) => c.includes(bad))).toBe(false);
    }
  });
});
