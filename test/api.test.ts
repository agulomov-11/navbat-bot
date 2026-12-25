// API tekshiruvi: haqiqiy server ishga tushadi, so'rovlar Telegram imzosi bilan yuboriladi.

import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/api.js";
import { signInitData, verifyInitData } from "../src/server/initData.js";
import { Notifier } from "../src/bot/notifier.js";
import { ADMIN, DOC_A, setup, type Env } from "./helpers.js";

const TOKEN = "123456:TEST_TOKEN";
const sent: { chatId: number; text: string }[] = [];
// Soxta Telegram: xabarlar yuborilmaydi, faqat yoziladi
const fakeApi = { sendMessage: async (chatId: number, text: string) => { sent.push({ chatId, text }); } } as any;

let env: Env;
let server: Server;
let base: string;

beforeEach(async () => {
  env = await setup();
  sent.length = 0;
  const notifier = new Notifier(fakeApi, () => "https://example.test");
  const app = createApp({ q: env.q, notifier, botToken: TOKEN, publicDir: path.resolve("public") });
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.close();
  await env.db.close();
});

function initDataFor(id: number, authDate = Math.floor(Date.now() / 1000)) {
  return signInitData({ auth_date: String(authDate), user: JSON.stringify({ id, first_name: "Test" }) }, TOKEN);
}

async function call(id: number | null, path: string, body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-Init-Data": id === null ? "" : initDataFor(id) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

describe("Telegram imzosi", () => {
  it("to'g'ri imzoni qabul qiladi, soxtasini rad etadi", () => {
    const good = initDataFor(42);
    expect(verifyInitData(good, TOKEN)?.id).toBe(42);
    expect(verifyInitData(good, "boshqa:token")).toBeNull();
    // ID ni almashtirib ko'rish (boshqa odam nomidan kirish urinishi)
    const forged = good.replace(encodeURIComponent('"id":42'), encodeURIComponent('"id":1'));
    expect(verifyInitData(forged, TOKEN)).toBeNull();
    // 2 kunlik eski imzo
    expect(verifyInitData(initDataFor(42, Math.floor(Date.now() / 1000) - 2 * 86400), TOKEN)).toBeNull();
  });
});

describe("API", () => {
  it("imzosiz so'rovni rad etadi", async () => {
    const r = await call(null, "/me");
    expect(r.status).toBe(401);
  });

  it("bemor: ro'yxatdan o'tadi, navbat oladi, shifokor chaqirganda xabar ketadi", async () => {
    expect((await call(5000, "/me")).data.user).toBeNull();
    expect((await call(5000, "/register", { fullName: "Zulfiya Saidova", phone: "905550123" })).status).toBe(200);

    const t = await call(5000, "/tickets", { doctorId: env.doctorA });
    expect(t.data).toMatchObject({ number: 1, room: "12" });

    const next = await call(DOC_A, "/doctor/next", {});
    expect(next.data.current.number).toBe(1);
    await new Promise((r) => setTimeout(r, 50)); // xabar orqada yuboriladi
    expect(sent).toContainEqual({ chatId: 5000, text: expect.stringContaining("hozir kiring") });
  });

  it("bemor shifokor tugmasini bosa olmaydi (403 emas, tushunarli xato)", async () => {
    await call(5000, "/register", { fullName: "Zulfiya Saidova", phone: "905550123" });
    const r = await call(5000, "/doctor/next", {});
    expect(r.status).toBe(400);
    expect(r.data.error).toBe("FORBIDDEN");
  });

  it("shifokor arizasi adminga boradi", async () => {
    await call(5000, "/register", { fullName: "Jamshid Ergashev", phone: "905550789" });
    const r = await call(5000, "/doctor/request", { departmentId: 4, room: "8" });
    expect(r.data.approved).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.find((m) => m.chatId === ADMIN)?.text).toContain("Jamshid Ergashev");

    await call(ADMIN, `/admin/requests/${r.data.request.id}/approve`, {});
    expect((await call(5000, "/me")).data.doctor.room).toBe("8");
  });

  it("mini app sahifasi ochiladi", async () => {
    const res = await fetch(base + "/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Stomatologiya navbati");
    expect((await fetch(base + "/health")).status).toBe(200);
  });
});
