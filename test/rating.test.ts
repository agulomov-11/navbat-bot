// Shifokor rasmi va baholar (yulduz) tekshiruvi.

import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, DOC_A, setup, type Env } from "./helpers.js";
import { AppError } from "../src/core/errors.js";
import { parsePhoto, stripJpegMetadata } from "../src/core/photo.js";
import { createApp } from "../src/server/api.js";
import { signInitData } from "../src/server/initData.js";
import { Notifier } from "../src/bot/notifier.js";

let env: Env;
beforeEach(async () => {
  env = await setup();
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

/** Kichik "JPEG": boshi, JFIF, EXIF (GPS shu yerda bo'ladi), izoh, rasm qismi, oxiri. */
function fakeJpeg(): Buffer {
  const seg = (marker: number, data: string) => {
    const body = Buffer.from(data);
    const head = Buffer.alloc(4);
    head[0] = 0xff;
    head[1] = marker;
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  };
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, "JFIF\0"),
    seg(0xe1, "Exif\0\0GPS-41.31N-69.24E"),
    seg(0xfe, "telefon modeli"),
    seg(0xdb, "jadval"),
    Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x11, 0x22, 0x33, 0xff, 0xd9]),
  ]);
}
const dataUrl = (b: Buffer) => "data:image/jpeg;base64," + b.toString("base64");

/** Bemor navbat oladi va shifokor uni qabul qilib bo'ladi. Navbat ID sini qaytaradi. */
async function visit(tg: number): Promise<number> {
  const { q, doctorA, patient } = env;
  await patient(tg);
  const t = await q.takeTicket(tg, doctorA);
  await q.callNext(DOC_A); // xonaga chaqirildi
  await q.callNext(DOC_A); // qabul tugadi
  return t.id;
}

describe("rasm", () => {
  it("EXIF (GPS) va izohni olib tashlaydi, rasm qismini saqlaydi", () => {
    const clean = stripJpegMetadata(fakeJpeg());
    expect(clean.includes(Buffer.from("GPS"))).toBe(false);
    expect(clean.includes(Buffer.from("telefon"))).toBe(false);
    expect(clean.includes(Buffer.from("JFIF"))).toBe(true);
    expect(clean.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });

  it("JPEG bo'lmasa yoki juda katta bo'lsa rad etadi", () => {
    expect(() => parsePhoto("data:image/png;base64,AAAA")).toThrow(AppError);
    expect(() => parsePhoto(dataUrl(Buffer.from("<script>alert(1)</script>")))).toThrow(AppError);
    expect(() => parsePhoto(dataUrl(Buffer.alloc(400 * 1024, 0xff)))).toThrow(AppError);
  });

  it("shifokor arizada rasm yuboradi, tasdiqlangach ro'yxatda rasm chiqadi", async () => {
    const { q, patient } = env;
    const tg = await patient(7001, "Nodira Aliyeva");
    const { request } = await q.requestDoctor(tg, { departmentId: 1, room: "3", photo: dataUrl(fakeJpeg()) });
    await q.approveDoctor(ADMIN, request.id);
    const d = (await q.listDoctors()).find((x) => x.id === request.id)!;
    expect(d.photoUrl).toMatch(new RegExp(`^/photo/${request.id}\\?v=\\d+$`));
    expect((await q.doctorPhoto(request.id))?.includes(Buffer.from("GPS"))).toBe(false);
  });

  it("boshqa shifokorning rasmini faqat admin almashtiradi", async () => {
    const { q, doctorA, doctorB } = env;
    expect(await errorCode(q.setDoctorPhoto(DOC_A, dataUrl(fakeJpeg()), doctorB))).toBe("FORBIDDEN");
    expect((await q.setDoctorPhoto(DOC_A, dataUrl(fakeJpeg())))?.id).toBe(doctorA); // o'zinikini mumkin
    expect((await q.setDoctorPhoto(ADMIN, dataUrl(fakeJpeg()), doctorB))?.photoUrl).toBeTruthy();
    expect(await errorCode(q.setDoctorPhoto(await env.patient(7002), dataUrl(fakeJpeg())))).toBe("FORBIDDEN");
  });
});

describe("baho (yulduz)", () => {
  it("qabul tugagach bemorga 'baholang' xabari boradi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(8001);
    await q.takeTicket(p, doctorA);
    await q.callNext(DOC_A);
    const r = await q.callNext(DOC_A);
    expect(r.notices.map((n) => [n.telegramId, n.kind])).toContainEqual([p, "rate"]);
  });

  it("faqat qabulda bo'lgan bemor baho beradi", async () => {
    const { q, doctorA, patient } = env;
    const p = await patient(8002);
    const t = await q.takeTicket(p, doctorA);
    // hali kutmoqda: baho yo'q
    expect(await errorCode(q.rateVisit(p, t.id, 5))).toBe("BAD_INPUT");
    await q.callNext(DOC_A);
    await q.callNext(DOC_A);
    // boshqa odam birovning navbatiga baho bera olmaydi
    expect(await errorCode(q.rateVisit(await patient(8003), t.id, 5))).toBe("NOT_FOUND");
    expect(await errorCode(q.rateVisit(p, t.id, 6))).toBe("BAD_INPUT");
    expect(await errorCode(q.rateVisit(p, t.id, 0))).toBe("BAD_INPUT");
    expect(await q.rateVisit(p, t.id, 4)).toEqual({ doctorName: "Karimova Dilnoza", stars: 4 });
  });

  it("bitta bemor bitta shifokorga faqat bitta baho beradi", async () => {
    const { q, doctorA } = env;
    const t1 = await visit(8010);
    await q.rateVisit(8010, t1, 5);
    await q.rateVisit(8010, t1, 5); // qayta bossa ham bitta
    const t2 = await env.q.takeTicket(8010, doctorA);
    await q.callNext(DOC_A);
    await q.callNext(DOC_A);
    await q.rateVisit(8010, t2.id, 2); // qayta kelib, fikrini o'zgartirdi: eskisi almashadi

    const d = await q.getDoctor(doctorA);
    expect(d).toMatchObject({ rating: 2, ratingCount: 1, served: 2 });
  });

  it("o'rtacha baho va qabul qilganlar soni", async () => {
    const { q, doctorA } = env;
    await q.rateVisit(8020, await visit(8020), 5);
    await q.rateVisit(8021, await visit(8021), 4);
    await visit(8022); // baho bermadi
    const d = await q.getDoctor(doctorA);
    expect(d).toMatchObject({ rating: 4.5, ratingCount: 2, served: 3 });
    expect((await q.getDoctor(env.doctorB)).rating).toBeNull();
  });

  it("muddati o'tgan qabulga baho berib bo'lmaydi", async () => {
    const t = await visit(8030);
    env.clock.now = new Date(env.clock.now.getTime() + 8 * 86_400_000);
    expect(await errorCode(env.q.rateVisit(8030, t, 5))).toBe("BAD_INPUT");
  });

  it("baholanmagan qabul 'Qabul qanday o'tdi?' ro'yxatida, baholangach yo'qoladi", async () => {
    const { q } = env;
    const t = await visit(8040);
    expect(await q.pendingRatings(8040)).toEqual([
      { ticketId: t, doctorId: env.doctorA, doctorName: "Karimova Dilnoza", departmentName: "Terapevt", photoUrl: null },
    ]);
    await q.rateVisit(8040, t, 5);
    expect(await q.pendingRatings(8040)).toEqual([]);
  });

  it("shifokor o'ziga baho bera olmaydi", async () => {
    const { q, doctorA } = env;
    const t = await q.takeTicket(DOC_A, doctorA);
    const r1 = await q.callNext(DOC_A);
    const r2 = await q.callNext(DOC_A);
    expect([...r1.notices, ...r2.notices].some((n) => n.kind === "rate")).toBe(false);
    expect(await errorCode(q.rateVisit(DOC_A, t.id, 5))).toBe("FORBIDDEN");
  });
});

describe("API: rasm va baho", () => {
  const TOKEN = "123456:TEST_TOKEN";
  let server: Server;
  let base: string;
  beforeEach(async () => {
    const notifier = new Notifier({ sendMessage: async () => {} } as any, () => "https://example.test");
    server = createApp({ q: env.q, notifier, botToken: TOKEN, publicDir: path.resolve("public") }).listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => {
    server.close();
  });
  const call = async (id: number, p: string, body?: unknown) => {
    const initData = signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) }, TOKEN);
    const res = await fetch(base + "/api" + p, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "X-Init-Data": initData },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };

  it("100 KB rasm yuklanadi va /photo orqali ochiladi", async () => {
    const big = Buffer.concat([fakeJpeg().subarray(0, -2), Buffer.alloc(100 * 1024, 0x55), Buffer.from([0xff, 0xd9])]);
    const r = await call(DOC_A, "/doctor/photo", { photo: dataUrl(big) });
    expect(r.status).toBe(200);
    const img = await fetch(base + r.data.doctor.photoUrl);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(img.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await img.arrayBuffer()).byteLength).toBeGreaterThan(100 * 1024);
    expect((await fetch(base + "/photo/99999")).status).toBe(404);
  });

  it("oddiy so'rovlar hali ham kichik bo'lishi kerak", async () => {
    const r = await call(DOC_A, "/register", { fullName: "x".repeat(50 * 1024), phone: "905550101" });
    expect(r.status).toBe(413);
  });

  it("/me baholanmagan qabulni qaytaradi, baho API orqali beriladi", async () => {
    const t = await visit(8050);
    expect((await call(8050, "/me")).data.rate).toHaveLength(1);
    expect((await call(8050, `/tickets/${t}/rate`, { stars: 5 })).status).toBe(200);
    expect((await call(8050, "/me")).data.rate).toHaveLength(0);
    expect((await call(8050, "/doctors")).data.find((d: any) => d.id === env.doctorA)).toMatchObject({ rating: 5, ratingCount: 1 });
  });
});
