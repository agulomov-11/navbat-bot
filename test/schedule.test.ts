// Vaqtga yozilish: bo'sh vaqtlar, xizmat vaqti, jadval surilishi va xabarlar.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, DOC_A, DOC_B, REG, setup, type Env } from "./helpers.js";
import { AppError } from "../src/core/errors.js";
import {
  DEFAULT_SCHEDULE as S,
  dayLabel,
  dayState,
  formatDays,
  formatTime,
  freeSlots,
  parseTime,
  planDay,
  tashkentClock,
} from "../src/core/schedule.js";

const at = (hm: string) => parseTime(hm)!;

describe("vaqt hisobi (bazasiz)", () => {
  it("Toshkent vaqti, hafta kuni va kun nomi", () => {
    // 2026-12-24 payshanba, UTC 04:00 = Toshkentda 09:00
    expect(tashkentClock(new Date("2026-12-24T04:00:00Z"))).toEqual({ weekday: 4, minutes: 540 });
    expect(tashkentClock(new Date("2026-12-27T10:00:00Z")).weekday).toBe(7);
    expect(dayLabel("2026-12-24", "2026-12-24")).toBe("Bugun");
    expect(dayLabel("2026-12-25", "2026-12-24")).toBe("Ertaga");
    expect(dayLabel("2026-12-28", "2026-12-24")).toBe("Dushanba, 28-dekabr");
  });

  it("ish holati: dam olish, ish oldidan, qabul, obed, ish tugagan", () => {
    expect(dayState(S, { weekday: 7, minutes: at("10:00") })).toBe("dayoff");
    expect(dayState(S, { weekday: 1, minutes: at("08:30") })).toBe("before");
    expect(dayState(S, { weekday: 1, minutes: at("12:45") })).toBe("lunch");
    expect(dayState(S, { weekday: 6, minutes: at("17:00") })).toBe("after");
  });

  it("bo'sh vaqtlar: band vaqtga va obedga tushmaydi", () => {
    // 9:00-9:40 band: 40 daqiqalik qabul eng erta 9:40 da
    expect(freeSlots(S, [[at("09:00"), at("09:40")]], 40)[0]).toBe(at("09:40"));
    const hour = freeSlots(S, [], 60);
    expect(hour).toContain(at("11:30")); // 12:30 da tugaydi
    expect(hour).not.toContain(at("11:45")); // obedga tushadi
    expect(hour).toContain(at("13:30"));
    expect(hour.at(-1)).toBe(at("16:00")); // 17:00 da tugaydi
    // bugun 10:02 bo'lsa, o'tgan vaqtlar ko'rsatilmaydi
    expect(freeSlots(S, [], 20, at("10:02"))[0]).toBe(at("10:05"));
  });

  it("shifokor cho'zilsa, keyingilar suriladi va 'kechroq' deyiladi", () => {
    // 10:00 da kirgan bemor 1 soat oladi (rejada 20 daqiqa edi)
    const plan = planDay(S, {
      now: at("10:00"),
      current: { calledAt: at("10:00"), minutes: 60 },
      onBreak: false,
      others: [],
      waiting: [
        { id: 1, start: at("10:20"), minutes: 20, noPull: false },
        { id: 2, start: at("10:40"), minutes: 20, noPull: false },
        { id: 3, start: at("12:00"), minutes: 20, noPull: false },
      ],
    });
    expect(plan.map((p) => [p.id, formatTime(p.start), formatTime(p.est), p.change?.kind ?? null])).toEqual([
      [1, "11:00", "11:00", "later"],
      [2, "11:20", "11:20", "later"],
      [3, "12:00", "12:00", null], // uning vaqtigacha ulguriladi
    ]);
  });

  it("oldingi bemor bekor qilsa: 1 soatdan ko'p vaqt bo'lsa, keyingilar zanjir bo'lib ertaroqqa o'tadi", () => {
    const input = {
      now: at("08:00"),
      current: null,
      onBreak: false,
      others: [{ start: at("09:00"), minutes: 40 }], // bekor qilingan
      waiting: [
        { id: 1, start: at("09:40"), minutes: 20, noPull: false },
        { id: 2, start: at("10:00"), minutes: 20, noPull: false },
        { id: 3, start: at("11:30"), minutes: 20, noPull: false }, // o'zi shu vaqtni tanlagan
      ],
    };
    const plan = planDay(S, input);
    expect(plan.map((p) => [formatTime(p.start), p.change?.kind ?? null])).toEqual([
      ["09:00", "earlier"],
      ["09:20", "earlier"],
      ["11:30", null],
    ]);
    // 1 soatdan kam qolgan bo'lsa, bezovta qilmaymiz
    expect(planDay(S, { ...input, now: at("08:30") })[0].change).toBeNull();
    // "Ulgurmayman" degan bemor qayta chaqirilmaydi
    const refused = { ...input, waiting: input.waiting.map((w) => (w.id === 1 ? { ...w, noPull: true } : w)) };
    expect(planDay(S, refused)[0].change).toBeNull();
  });

  it("vaqt va kunlarni yozish/o'qish", () => {
    expect(parseTime("9:00")).toBe(540);
    expect(parseTime("25:00")).toBeNull();
    expect(formatDays("123456")).toBe("Du–Sh");
    expect(formatDays("135")).toBe("Du, Ch, Ju");
  });
});

let env: Env;
beforeEach(async () => {
  env = await setup(); // payshanba 2026-12-24, soat 09:00
});
afterEach(async () => {
  await env.db.close();
});

async function errorCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof AppError) return err.code;
    throw err;
  }
  return "OK";
}
const setClock = (hm: string, date = "2026-12-24") => {
  const [h, m] = hm.split(":").map(Number);
  env.clock.now = new Date(`${date}T${String(h - 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
};
const schedule = (over: Partial<Record<string, unknown>> = {}) => ({
  workStart: "09:00", workEnd: "17:00", lunchStart: "12:30", lunchEnd: "13:30", workDays: "123456", ...over,
});
async function serviceId(name: string): Promise<number> {
  const s = (await env.q.listServices()).find((x) => x.name.startsWith(name));
  if (!s) throw new Error(`xizmat yo'q: ${name}`);
  return s.id;
}

describe("vaqtga yozilish", () => {
  it("xizmatlar, 7 kun va bo'sh vaqtlar ko'rinadi", async () => {
    const { q, doctorA } = env;
    const o = await q.bookingOptions(doctorA);
    expect(o.services.map((s) => [s.name, s.minutes])).toEqual([
      ["Ko\u2018rik va maslahat", 20], ["Plomba qo\u2018yish", 40], ["Plombani almashtirish", 40], ["Kanal davolash", 60],
    ]);
    expect(o.days.map((d) => d.short)).toEqual(["Bugun", "Ertaga", "Sh 26", "Ya 27", "Du 28", "Se 29", "Ch 30"]);
    expect(o.days.find((d) => d.short === "Ya 27")?.open).toBe(false); // yakshanba
    expect(o.day).toBe("2026-12-24");
    expect(o.slots.slice(0, 3)).toEqual(["09:00", "09:15", "09:30"]);
  });

  it("plomba 40 daqiqa oladi: keyingi bemor undan keyin yoziladi", async () => {
    const { q, doctorA, patient } = env;
    const plomba = await serviceId("Plomba qo");
    const t1 = await q.takeTicket(await patient(7001), doctorA, { serviceId: plomba, time: "09:00" });
    expect(t1).toMatchObject({ startAt: "09:00", minutes: 40, arriveBy: "08:30", dayLabel: "Bugun" });

    const o = await q.bookingOptions(doctorA);
    expect(o.slots[0]).toBe("09:40");
    expect(await errorCode(q.takeTicket(await patient(7002), doctorA, { time: "09:15" }))).toBe("SLOT_TAKEN");
    const t2 = await q.takeTicket(await patient(7003), doctorA);
    expect(t2).toMatchObject({ startAt: "09:40", minutes: 20, ahead: 1 });
  });

  it("boshqa kunga yoziladi; yakshanba va 7 kundan keyin yo'q", async () => {
    const { q, doctorA, doctorB, patient } = env;
    const p = await patient(7100);
    const t = await q.takeTicket(p, doctorA, { day: "2026-12-25", time: "10:00" });
    expect(t).toMatchObject({ day: "2026-12-25", dayLabel: "Ertaga", startAt: "10:00", arriveBy: "09:30" });
    expect((await q.myTickets(p)).map((x) => x.dayLabel)).toEqual(["Ertaga"]);
    // bitta shifokorga bitta yozilish (boshqa kunga ham)
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("ALREADY_IN_QUEUE");
    expect(await errorCode(q.takeTicket(p, doctorB, { day: "2026-12-27" }))).toBe("DOCTOR_CLOSED");
    expect(await errorCode(q.takeTicket(p, doctorB, { day: "2027-01-05" }))).toBe("BAD_INPUT");
    // shifokor ertangi yozilishlarni ko'radi
    expect((await q.doctorQueue(DOC_A)).upcoming).toEqual([{ day: "2026-12-25", label: "Ertaga", count: 1 }]);
  });

  it("kun to'lsa, bemor o'zi yozilolmaydi, registratura esa yozadi", async () => {
    const { q, doctorA, patient } = env;
    await q.setSchedule(DOC_A, schedule({ workEnd: "11:00", lunchStart: "", lunchEnd: "" }));
    const kanal = await serviceId("Kanal");
    await q.takeTicket(await patient(7201), doctorA, { serviceId: kanal });
    await q.takeTicket(await patient(7202), doctorA, { serviceId: kanal });
    expect((await q.getDoctor(doctorA)).full).toBe(true);
    expect((await q.getDoctor(doctorA)).nextFree).toMatchObject({ label: "Ertaga", time: "09:00" });
    expect(await errorCode(q.takeTicket(await patient(7203), doctorA))).toBe("DAY_FULL");
    const walkIn = await q.takeTicketForWalkIn(REG, doctorA, { fullName: "Hasan Tursunov" });
    expect(walkIn.startAt).toBe("11:00");
  });

  it("ish tugagach, dam olish kuni va Telegrami ulanmagan shifokorga yozilmaydi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(7300);
    setClock("17:10");
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("DOCTOR_CLOSED");
    setClock("10:00", "2026-12-27");
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("DOCTOR_CLOSED");
    setClock("07:30"); // ish boshlanmagan: 9:00 ga yoziladi
    expect((await q.takeTicket(p, doctorA)).startAt).toBe("09:00");
    const d = await q.addDoctor(ADMIN, { fullName: "Yangi Shifokor", departmentId: 1, room: "3" });
    expect(await errorCode(q.takeTicket(await patient(7301), d.id))).toBe("DOCTOR_NOT_LINKED");
  });
});

describe("jadval surilishi va xabarlar", () => {
  it("shifokor qabulni cho'zsa, keyingilarga 'surildi' xabari boradi", async () => {
    const { q, doctorA, patient } = env;
    const ps = [await patient(7401), await patient(7402), await patient(7403)];
    const ts = [];
    for (const p of ps) ts.push(await q.takeTicket(p, doctorA)); // 9:00, 9:20, 9:40
    await q.callNext(DOC_A); // 1-bemor 9:00 da kirdi
    const notices = await q.setTicketMinutes(DOC_A, ts[0].id, 60); // "bu 1 soat oladi"
    expect(notices.map((n) => [n.telegramId, n.kind, n.startAt, n.oldStartAt])).toEqual([
      [ps[1], "later", "10:00", "09:20"],
      [ps[2], "later", "10:20", "09:40"],
    ]);
    expect((await q.myTickets(ps[1]))[0].startAt).toBe("10:00");
    // boshqa shifokor va bemor o'zgartira olmaydi, registratura oladi
    expect(await errorCode(q.setTicketMinutes(DOC_B, ts[1].id, 30))).toBe("FORBIDDEN");
    expect(await errorCode(q.setTicketMinutes(ps[1], ts[1].id, 30))).toBe("FORBIDDEN");
    expect(await q.setTicketMinutes(REG, ts[1].id, 30)).toEqual([]);
  });

  it("bekor qilinsa, 1 soatdan ko'p vaqt bo'lsa 'ertaroq keldi'; 'ulgurmayman' desa eski vaqt qoladi", async () => {
    const { q, doctorA, patient } = env;
    setClock("08:00");
    const plomba = await serviceId("Plomba qo");
    const [p1, p2, p3, p4] = [await patient(7501), await patient(7502), await patient(7503), await patient(7504)];
    const t1 = await q.takeTicket(p1, doctorA, { serviceId: plomba }); // 9:00-9:40
    const t2 = await q.takeTicket(p2, doctorA); // 9:40
    await q.takeTicket(p3, doctorA); // 10:00

    const notices = await q.cancelTicket(p1, t1.id);
    expect(notices.map((n) => [n.telegramId, n.kind, n.startAt, n.oldStartAt])).toEqual([
      [p2, "earlier", "09:00", "09:40"],
      [p3, "earlier", "09:20", "10:00"],
    ]);
    // eski vaqti hali band: boshqa odam olib qo'ymaydi
    expect((await q.bookingOptions(doctorA)).slots).not.toContain("09:40");
    expect(await errorCode(q.takeTicket(p4, doctorA, { time: "09:40" }))).toBe("SLOT_TAKEN");

    const kept = await q.keepOldTime(p2, t2.id);
    expect(kept.startAt).toBe("09:40");
    expect(await q.tick()).toEqual([]); // qayta bezovta qilinmaydi
    expect(await errorCode(q.keepOldTime(p2, t2.id))).toBe("NOTHING_TO_DO");
    expect(await errorCode(q.keepOldTime(p4, t2.id))).toBe("FORBIDDEN");
  });

  it("qabuldan 1,5 soat oldin eslatma boradi, bir marta", async () => {
    const { q, doctorA, patient } = env;
    setClock("08:00");
    const p = await patient(7601);
    await q.takeTicket(p, doctorA, { time: "11:00" });
    setClock("09:29");
    expect(await q.tick()).toEqual([]);
    setClock("09:30");
    const notices = await q.tick();
    expect(notices.map((n) => [n.telegramId, n.kind, n.startAt, n.arriveBy])).toEqual([[p, "remind", "11:00", "10:30"]]);
    expect(await q.tick()).toEqual([]);
  });

  it("yaqin vaqtga yozilganga eslatma kerak emas", async () => {
    const { q, doctorA, patient } = env;
    await q.takeTicket(await patient(7701), doctorA, { time: "10:00" });
    expect(await q.tick()).toEqual([]);
  });
});

describe("xizmatlarni admin boshqaradi", () => {
  it("qo'shadi, vaqtini o'zgartiradi, olib tashlaydi", async () => {
    const { q, patient } = env;
    const terapevt = (await q.listDepartments()).find((d) => d.name === "Terapevt")!;
    const s = await q.saveService(ADMIN, { departmentId: terapevt.id, name: "Tish oqartirish", minutes: 60 });
    expect(s).toMatchObject({ name: "Tish oqartirish", minutes: 60 });
    expect((await q.saveService(ADMIN, { id: s.id, departmentId: terapevt.id, name: "Tish oqartirish", minutes: 90 })).minutes).toBe(90);
    expect(await errorCode(q.saveService(DOC_A, { departmentId: terapevt.id, name: "Boshqa", minutes: 30 }))).toBe("FORBIDDEN");
    expect(await errorCode(q.saveService(await patient(7800), { departmentId: terapevt.id, name: "Xizmat", minutes: 30 }))).toBe("FORBIDDEN");
    expect(await errorCode(q.saveService(ADMIN, { departmentId: terapevt.id, name: "Juda uzoq", minutes: 600 }))).toBe("BAD_INPUT");
    await q.removeService(ADMIN, s.id);
    expect((await q.listServices(terapevt.id)).map((x) => x.name)).not.toContain("Tish oqartirish");
  });

  it("ish vaqtini shifokor o'zi, admin istalganini o'zgartiradi", async () => {
    const { q, doctorB } = env;
    const d = await q.setSchedule(DOC_A, schedule({ workStart: "08:00", workEnd: "14:00", lunchStart: "", lunchEnd: "", workDays: "1357" }));
    expect(d.schedule).toMatchObject({ workStart: "08:00", workEnd: "14:00", lunchStart: "14:00", workDays: "1357" });
    expect(await errorCode(q.setSchedule(DOC_A, schedule(), doctorB))).toBe("FORBIDDEN");
    expect((await q.setSchedule(ADMIN, schedule({ workStart: "10:00" }), doctorB)).schedule.workStart).toBe("10:00");
    expect(await errorCode(q.setSchedule(DOC_A, schedule({ lunchStart: "18:00", lunchEnd: "19:00" })))).toBe("BAD_INPUT");
    expect(await errorCode(q.setSchedule(DOC_A, schedule({ workDays: "" })))).toBe("BAD_INPUT");
  });
});
