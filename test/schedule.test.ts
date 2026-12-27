// Ish vaqti, obed va "taxminan soat nechada kiraman?" hisobi.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, DOC_A, REG, setup, type Env } from "./helpers.js";
import { AppError } from "../src/core/errors.js";
import { noticeText } from "../src/core/messages.js";
import {
  DEFAULT_SCHEDULE as S,
  dayState,
  estimateStarts,
  formatDays,
  formatTime,
  parseTime,
  tashkentClock,
} from "../src/core/schedule.js";

const at = (hm: string) => parseTime(hm)!;
const times = (list: number[]) => list.map(formatTime);

describe("vaqt hisobi (bazasiz)", () => {
  it("Toshkent vaqti va hafta kuni", () => {
    // 2026-12-24 payshanba, UTC 04:00 = Toshkentda 09:00
    expect(tashkentClock(new Date("2026-12-24T04:00:00Z"))).toEqual({ weekday: 4, minutes: 540 });
    // 2026-12-27 yakshanba
    expect(tashkentClock(new Date("2026-12-27T10:00:00Z")).weekday).toBe(7);
  });

  it("ish holati: dam olish, ish oldidan, qabul, obed, ish tugagan", () => {
    expect(dayState(S, { weekday: 7, minutes: at("10:00") })).toBe("dayoff");
    expect(dayState(S, { weekday: 1, minutes: at("08:30") })).toBe("before");
    expect(dayState(S, { weekday: 1, minutes: at("09:00") })).toBe("open");
    expect(dayState(S, { weekday: 1, minutes: at("12:45") })).toBe("lunch");
    expect(dayState(S, { weekday: 1, minutes: at("13:30") })).toBe("open");
    expect(dayState(S, { weekday: 6, minutes: at("17:00") })).toBe("after");
  });

  it("bo'sh xona: har bemor 20 daqiqadan keyin", () => {
    expect(times(estimateStarts(S, at("10:00"), null, 20, 3))).toEqual(["10:00", "10:20", "10:40"]);
  });

  it("ish boshlanmagan bo'lsa, 9:00 dan hisoblanadi", () => {
    expect(times(estimateStarts(S, at("07:40"), null, 20, 2))).toEqual(["09:00", "09:20"]);
  });

  it("obed (12:30-13:30) ga to'g'ri kelsa, keyingi bemor obeddan keyin kiradi", () => {
    expect(times(estimateStarts(S, at("12:00"), null, 20, 4))).toEqual(["12:00", "12:20", "13:30", "13:50"]);
    // obed paytida navbat olgan odam 13:30 dan
    expect(times(estimateStarts(S, at("12:50"), null, 20, 1))).toEqual(["13:30"]);
  });

  it("xonadagi bemor uzoq qolsa: kamida 3 daqiqa deb hisoblanadi", () => {
    // 20 daqiqalik qabulga 8 daqiqadan beri ichkarida: yana ~12 daqiqa
    expect(times(estimateStarts(S, at("10:00"), 8, 20, 2))).toEqual(["10:12", "10:32"]);
    // 45 daqiqadan beri ichkarida (o'rtachadan uzoq): "hozir chiqadi" emas, 3 daqiqa
    expect(times(estimateStarts(S, at("10:00"), 45, 20, 1))).toEqual(["10:03"]);
  });

  it("vaqt va kunlarni yozish/o'qish", () => {
    expect(parseTime("9:00")).toBe(540);
    expect(parseTime("17:30")).toBe(1050);
    expect(parseTime("25:00")).toBeNull();
    expect(parseTime("abc")).toBeNull();
    expect(formatDays("123456")).toBe("Du–Sh");
    expect(formatDays("135")).toBe("Du, Ch, Ju");
  });
});

let env: Env;
beforeEach(async () => {
  env = await setup(); // payshanba, soat 09:00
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
  workStart: "09:00", workEnd: "17:00", lunchStart: "12:30", lunchEnd: "13:30", workDays: "123456", visitMinutes: 20, ...over,
});

describe("navbatda taxminiy vaqt", () => {
  it("bemor ko'radi: soat nechada kiradi", async () => {
    const { q, doctorA, patient } = env;
    const t1 = await q.takeTicket(await patient(9001), doctorA);
    const t2 = await q.takeTicket(await patient(9002), doctorA);
    expect([t1.etaAt, t2.etaAt]).toEqual(["09:00", "09:20"]);
    expect(t2.etaMinutes).toBe(20);
    const d = await q.getDoctor(doctorA);
    expect(d).toMatchObject({ dayState: "open", nextAt: "09:40", avgMinutes: 20, full: false });
    expect(d.schedule).toMatchObject({ workStart: "09:00", lunchStart: "12:30", daysText: "Du–Sh" });
  });

  it("o'rtacha vaqt oxirgi qabullardan o'rganiladi", async () => {
    const { q, doctorA, patient } = env;
    for (let i = 0; i < 6; i++) await q.takeTicket(await patient(9100 + i), doctorA);
    await q.callNext(DOC_A);
    for (let i = 0; i < 5; i++) {
      env.clock.now = new Date(env.clock.now.getTime() + 10 * 60_000); // har qabul 10 daqiqa
      await q.callNext(DOC_A);
    }
    expect((await q.getDoctor(doctorA)).avgMinutes).toBe(10);
  });

  it("ish tugagach va dam olish kuni navbat berilmaydi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(9200);
    setClock("17:10");
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("DOCTOR_CLOSED");
    setClock("10:00", "2026-12-27"); // yakshanba
    expect(await errorCode(q.takeTicket(p, doctorA))).toBe("DOCTOR_CLOSED");
    setClock("07:30"); // ish boshlanmagan: navbatga yozilsa bo'ladi
    expect((await q.takeTicket(p, doctorA)).etaAt).toBe("09:00");
  });

  it("kun to'lsa, bemor o'zi ololmaydi, registratura esa yoza oladi", async () => {
    const { q, doctorA, patient } = env;
    await q.setSchedule(DOC_A, schedule({ visitMinutes: 60 }));
    // 9-17, obed 1 soat: 7 ta bir soatlik qabul
    for (let i = 0; i < 7; i++) await q.takeTicket(await patient(9300 + i), doctorA);
    expect((await q.getDoctor(doctorA)).full).toBe(true);
    expect(await errorCode(q.takeTicket(await patient(9399), doctorA))).toBe("DAY_FULL");
    expect((await q.takeTicketForWalkIn(REG, doctorA, { fullName: "Hasan Tursunov" })).number).toBe(8);
  });

  it("Telegrami ulanmagan shifokorga navbat yo'q", async () => {
    const { q, patient } = env;
    const d = await q.addDoctor(ADMIN, { fullName: "Yangi Shifokor", departmentId: 1, room: "3" });
    expect(await errorCode(q.takeTicket(await patient(9400), d.id))).toBe("DOCTOR_NOT_LINKED");
  });
});

describe("ish vaqtini o'zgartirish", () => {
  it("shifokor o'zinikini, admin istalganini; noto'g'ri vaqt rad etiladi", async () => {
    const { q, doctorA, doctorB, patient } = env;
    const d = await q.setSchedule(DOC_A, schedule({ workStart: "08:00", workEnd: "14:00", lunchStart: "", lunchEnd: "", workDays: "1357" }));
    expect(d.schedule).toMatchObject({ workStart: "08:00", workEnd: "14:00", lunchStart: "14:00", workDays: "1357" });
    expect(await errorCode(q.setSchedule(DOC_A, schedule(), doctorB))).toBe("FORBIDDEN");
    expect((await q.setSchedule(ADMIN, schedule({ visitMinutes: 30 }), doctorB)).avgMinutes).toBe(30);
    expect(await errorCode(q.setSchedule(await patient(9500), schedule()))).toBe("FORBIDDEN");
    expect(await errorCode(q.setSchedule(DOC_A, schedule({ lunchStart: "18:00", lunchEnd: "19:00" })))).toBe("BAD_INPUT");
    expect(await errorCode(q.setSchedule(DOC_A, schedule({ workDays: "" })))).toBe("BAD_INPUT");
    expect(await errorCode(q.setSchedule(DOC_A, schedule({ visitMinutes: 2 })))).toBe("BAD_INPUT");
    expect((await q.getDoctor(doctorA)).schedule.workDays).toBe("1357");
  });
});

describe("'yetib keling' xabari vaqt bo'yicha", () => {
  it("ertalab navbat olganlarga ish boshlanishiga 30 daqiqa qolganda xabar boradi", async () => {
    const { q, doctorA, patient } = env;
    await q.setSchedule(DOC_A, schedule({ visitMinutes: 5 }));
    setClock("08:00");
    const ps: number[] = [];
    for (let i = 0; i < 6; i++) {
      ps.push(await patient(9600 + i));
      await q.takeTicket(ps[i], doctorA);
    }
    // 5-chi (09:20) va 6-chi (09:25): hali erta
    expect(await q.tick()).toEqual([]);
    setClock("08:55");
    const notices = await q.tick();
    expect(notices.map((n) => [n.telegramId, n.kind])).toEqual([[ps[4], "come"], [ps[5], "come"]]);
    expect(notices[0]).toMatchObject({ etaAt: "09:20", etaMinutes: 25 });
    expect(await q.tick()).toEqual([]); // ikkinchi marta yuborilmaydi
  });

  it("xabar matnida vaqt bor", () => {
    const base = { telegramId: 1, ticketId: 1, number: 24, room: "12", doctorName: "Karimova Dilnoza" };
    expect(noticeText({ ...base, kind: "come", ahead: 4, etaMinutes: 25, etaAt: "10:40" })).toBe(
      "Navbatingizga taxminan 25 daqiqa qoldi (10:40 atrofida).\nOldingizda 4 kishi. Klinikaga yetib keling.\nRaqamingiz 24, 12-xona.",
    );
  });
});
