// Baza tuzilishi: stomatologiya bo'limlari va eski (poliklinika) bazadan o'tish.

import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../src/db/pglite.js";
import { DEFAULT_DEPARTMENTS, migrate } from "../src/db/schema.js";

describe("bo'limlar", () => {
  it("yangi bazada yo'nalishlar bo'limi va izohi bilan yoziladi", async () => {
    const db = await createMemoryDb();
    await migrate(db);
    await migrate(db); // ikki marta ishlasa ham buzilmaydi
    const { rows } = await db.query(`SELECT section, name, icon, hint FROM departments ORDER BY sort`);
    expect(rows).toEqual(DEFAULT_DEPARTMENTS);
    // Bosh sahifadagi tugmalar tartibi
    expect([...new Set(rows.map((r) => r.section))]).toEqual(["Stomatologiya", "Pediatriya", "Oftalmologiya"]);
    await db.close();
  });

  it("eski poliklinika bo'limlari o'chadi, shifokori borlari qoladi", async () => {
    const db = await createMemoryDb();
    // Eski baza: hint ustuni yo'q, LOR, Ko'z va boshqalar bor, LOR da bitta shifokor ishlaydi
    await db.exec(`
      CREATE TABLE departments (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE,
        icon TEXT NOT NULL DEFAULT 'stetoskop', sort INT NOT NULL DEFAULT 0);
      INSERT INTO departments (name, icon, sort) VALUES
        ('Terapevt', 'stetoskop', 1), ('LOR', 'quloq', 2), ('Ko\u2018z', 'koz', 3), ('Asab', 'asab', 8);
      CREATE TABLE doctors (id SERIAL PRIMARY KEY, full_name TEXT NOT NULL,
        department_id INT NOT NULL REFERENCES departments (id), room TEXT NOT NULL);
      INSERT INTO doctors (full_name, department_id, room)
        SELECT 'Eski Shifokor', id, '1' FROM departments WHERE name = 'LOR';
    `);
    await migrate(db);

    const names = (await db.query(`SELECT name FROM departments ORDER BY sort, name`)).rows.map((r) => r.name);
    expect(names).not.toContain("Asab");
    expect(names).not.toContain("Ko\u2018z");
    expect(names).toContain("LOR"); // shifokori bor, admin o'zi hal qiladi
    expect(names).toContain("Jarroh");

    const terapevt = (await db.query(`SELECT icon, hint FROM departments WHERE name = 'Terapevt'`)).rows[0];
    expect(terapevt).toEqual({ icon: "tish", hint: "Tish davolash, plomba" });
    await db.close();
  });
});
