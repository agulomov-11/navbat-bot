// Testlar uchun tayyor muhit: xotiradagi baza, admin, 2 ta shifokor, bemorlar.

import { createMemoryDb } from "../src/db/pglite.js";
import { migrate } from "../src/db/schema.js";
import { QueueService } from "../src/core/queue.js";
import type { Db } from "../src/db/db.js";

export const ADMIN = 1;
export const DOC_A = 101; // Karimova Dilnoza, Terapevt, 12-xona
export const DOC_B = 102; // Yusupov Anvar, Terapevt, 14-xona
export const REG = 201; // registratura

export interface Env {
  db: Db;
  q: QueueService;
  clock: { now: Date };
  doctorA: number;
  doctorB: number;
  /** Yangi bemor ro'yxatdan o'tkazadi va uning telegram ID sini qaytaradi. */
  patient: (tg: number, name?: string) => Promise<number>;
}

export async function setup(): Promise<Env> {
  const db = await createMemoryDb();
  await migrate(db);
  // Toshkentda 2026-12-24, soat 09:00 (UTC 04:00)
  const clock = { now: new Date("2026-12-24T04:00:00Z") };
  const q = new QueueService(db, { adminTelegramId: ADMIN, now: () => clock.now });

  await q.register(ADMIN, { fullName: "Bosh Admin", phone: "+998 90 000 00 01" });
  const terapevt = (await q.listDepartments()).find((d) => d.name === "Terapevt")!;
  const a = await q.addDoctor(ADMIN, { fullName: "Karimova Dilnoza", departmentId: terapevt.id, room: "12" });
  const b = await q.addDoctor(ADMIN, { fullName: "Yusupov Anvar", departmentId: terapevt.id, room: "14-xona" });

  for (const [tg, name, phone, doctorId] of [
    [DOC_A, "Karimova Dilnoza", "905550101", a.id],
    [DOC_B, "Yusupov Anvar", "905550102", b.id],
  ] as const) {
    const u = await q.register(tg, { fullName: name, phone });
    await q.setRole(ADMIN, { userId: u.id, role: "shifokor", doctorId });
  }
  const reg = await q.register(REG, { fullName: "Registratura Xodimi", phone: "905550200" });
  await q.setRole(ADMIN, { userId: reg.id, role: "registratura" });

  let phoneSeq = 1000;
  const patient = async (tg: number, name = `Bemor ${tg}`) => {
    await q.register(tg, { fullName: name, phone: `90555${String(phoneSeq++).padStart(4, "0")}` });
    return tg;
  };

  return { db, q, clock, doctorA: a.id, doctorB: b.id, patient };
}
