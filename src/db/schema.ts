// Baza jadvallari. Har ishga tushganda xavfsiz qayta bajariladi (IF NOT EXISTS).
// Faqat ism va telefon saqlanadi: kasallik yoki tashxis uchun ustun YO'Q va bo'lmasligi kerak.

import type { Db } from "./db.js";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  telegram_id BIGINT NOT NULL UNIQUE,
  full_name   TEXT   NOT NULL,
  phone       TEXT,
  role        TEXT   NOT NULL DEFAULT 'bemor'
              CHECK (role IN ('bemor', 'shifokor', 'registratura', 'admin')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_phone_idx ON users (phone);

CREATE TABLE IF NOT EXISTS departments (
  id    SERIAL PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  icon  TEXT NOT NULL DEFAULT 'tish',
  hint  TEXT NOT NULL DEFAULT '',   -- bemorga oddiy tilda: "Tish olish", "Breket"
  section TEXT NOT NULL DEFAULT 'Stomatologiya', -- bosh sahifadagi katta tugma: Stomatologiya, Pediatriya...
  sort  INT  NOT NULL DEFAULT 0
);
-- Eski bazada bu ustunlar yo'q edi
ALTER TABLE departments ADD COLUMN IF NOT EXISTS hint TEXT NOT NULL DEFAULT '';
ALTER TABLE departments ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT 'Stomatologiya';
ALTER TABLE departments ALTER COLUMN icon SET DEFAULT 'tish';

CREATE TABLE IF NOT EXISTS doctors (
  id            SERIAL PRIMARY KEY,
  full_name     TEXT NOT NULL,
  department_id INT  NOT NULL REFERENCES departments (id),
  room          TEXT NOT NULL,
  user_id       INT  UNIQUE REFERENCES users (id) ON DELETE SET NULL,
  accepting     BOOLEAN NOT NULL DEFAULT true,   -- false = "Bugun qabul yo'q"
  on_break      BOOLEAN NOT NULL DEFAULT false,  -- true = tanaffus, yangi navbat yopiq
  active        BOOLEAN NOT NULL DEFAULT true,   -- false = ro'yxatdan olib tashlangan
  approved      BOOLEAN NOT NULL DEFAULT true,   -- false = shifokor o'zi ariza bergan, admin tasdig'ini kutmoqda
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doctors_department_idx ON doctors (department_id);
-- Shifokor rasmi (JPEG, kichraytirilgan, GPS kabi ma'lumotlarsiz). photo_at = rasm yangilangan vaqt.
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS photo BYTEA;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS photo_at TIMESTAMPTZ;
-- Ish vaqti (kun boshidan daqiqa): 540 = 9:00, 1020 = 17:00, obed 750-810 = 12:30-13:30.
-- work_days: "123456" = dushanbadan shanbagacha. visit_minutes: bitta bemorga taxminan necha daqiqa.
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS work_start    SMALLINT NOT NULL DEFAULT 540;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS work_end      SMALLINT NOT NULL DEFAULT 1020;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS lunch_start   SMALLINT NOT NULL DEFAULT 750;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS lunch_end     SMALLINT NOT NULL DEFAULT 810;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS work_days     TEXT     NOT NULL DEFAULT '123456';
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS visit_minutes SMALLINT NOT NULL DEFAULT 20;

-- Har shifokorda har kuni raqam 1 dan boshlanadi. Shu jadval oxirgi berilgan raqamni saqlaydi.
CREATE TABLE IF NOT EXISTS daily_counters (
  doctor_id   INT  NOT NULL REFERENCES doctors (id) ON DELETE CASCADE,
  day         DATE NOT NULL,
  last_number INT  NOT NULL,
  PRIMARY KEY (doctor_id, day)
);

CREATE TABLE IF NOT EXISTS tickets (
  id            SERIAL PRIMARY KEY,
  doctor_id     INT  NOT NULL REFERENCES doctors (id),
  day           DATE NOT NULL,
  number        INT  NOT NULL,
  user_id       INT  REFERENCES users (id) ON DELETE SET NULL, -- telefoni yo'q bemorda bo'sh
  patient_name  TEXT NOT NULL,
  patient_phone TEXT,
  status        TEXT NOT NULL DEFAULT 'waiting'
                CHECK (status IN ('waiting', 'called', 'done', 'no_show', 'cancelled')),
  created_by    INT  REFERENCES users (id) ON DELETE SET NULL,
  notified_3    BOOLEAN NOT NULL DEFAULT false, -- "3 kishi qoldi" xabari yuborilganmi
  notified_1    BOOLEAN NOT NULL DEFAULT false, -- "1 kishi qoldi" xabari yuborilganmi
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  called_at     TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ,
  UNIQUE (doctor_id, day, number)               -- ikki kishiga bir xil raqam tushmaydi
);
-- Bemor bitta shifokorga bir vaqtda faqat bitta faol navbat oladi.
CREATE UNIQUE INDEX IF NOT EXISTS tickets_one_active_per_patient
  ON tickets (doctor_id, day, user_id)
  WHERE user_id IS NOT NULL AND status IN ('waiting', 'called');
-- Shifokor xonasida bir vaqtda faqat bitta odam bo'ladi.
CREATE UNIQUE INDEX IF NOT EXISTS tickets_one_called_per_doctor
  ON tickets (doctor_id, day)
  WHERE status = 'called';
CREATE INDEX IF NOT EXISTS tickets_queue_idx ON tickets (doctor_id, day, status, number);
CREATE INDEX IF NOT EXISTS tickets_user_idx ON tickets (user_id, day);

-- Shifokorga baho (1-5 yulduz). Soxta baho bo'lmasligi uchun:
--   * faqat shu shifokorda qabulda bo'lgan (navbati "done") bemor baho beradi;
--   * bitta bemor bitta shifokorga BITTA baho beradi (qayta kelsa, bahosini yangilaydi).
CREATE TABLE IF NOT EXISTS ratings (
  doctor_id  INT NOT NULL REFERENCES doctors (id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  ticket_id  INT NOT NULL REFERENCES tickets (id) ON DELETE CASCADE, -- qaysi qabuldan keyin
  stars      SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (doctor_id, user_id)
);
`;

/**
 * Yo'nalishlar. section = bosh sahifadagi katta tugma (Stomatologiya, Pediatriya...),
 * name = shifokor mutaxassisligi, hint = bemor tushunadigan qisqa izoh.
 * Bosh sahifada tugmalar shu tartibda chiqadi. Admin keyin yana qo'shishi mumkin.
 */
export const DEFAULT_DEPARTMENTS: { section: string; name: string; icon: string; hint: string }[] = [
  { section: "Stomatologiya", name: "Terapevt", icon: "tish", hint: "Tish davolash, plomba" },
  { section: "Stomatologiya", name: "Jarroh", icon: "jarroh", hint: "Tish olish" },
  { section: "Stomatologiya", name: "Ortoped", icon: "toj", hint: "Protez, koronka" },
  { section: "Stomatologiya", name: "Ortodont", icon: "breket", hint: "Breket, tishni tekislash" },
  { section: "Stomatologiya", name: "Bolalar stomatologi", icon: "bola", hint: "Bolalar tishi" },
  { section: "Stomatologiya", name: "Gigiyenist", icon: "tozalash", hint: "Tish tozalash" },
  { section: "Pediatriya", name: "Pediatr", icon: "bola", hint: "Bolani ko\u2018rik, isitma, yo\u2018tal" },
  { section: "Pediatriya", name: "Neonatolog", icon: "chaqaloq", hint: "Chaqaloqlar (1 oygacha)" },
  { section: "Oftalmologiya", name: "Oftalmolog", icon: "koz", hint: "Ko\u2018z tekshiruvi, ko\u2018zoynak" },
  { section: "Oftalmologiya", name: "Bolalar oftalmologi", icon: "bola", hint: "Bolalar ko\u2018zi" },
];

/** Avval bot butun poliklinika uchun edi. Shu bo'limlarda shifokor bo'lmasa, o'chiriladi. */
const OLD_DEPARTMENTS = ["LOR", "Ko\u2018z", "Tish", "Bolalar", "Ayollar", "Yurak", "Asab"];

export async function migrate(db: Db): Promise<void> {
  await db.exec(SCHEMA_SQL);
  await db.query(
    `DELETE FROM departments d
      WHERE d.name = ANY($1::text[])
        AND NOT EXISTS (SELECT 1 FROM doctors WHERE department_id = d.id)`,
    [OLD_DEPARTMENTS],
  );
  for (const [i, d] of DEFAULT_DEPARTMENTS.entries()) {
    await db.query(
      `INSERT INTO departments (name, icon, hint, section, sort) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (name) DO UPDATE
         SET icon = EXCLUDED.icon, hint = EXCLUDED.hint, section = EXCLUDED.section, sort = EXCLUDED.sort`,
      [d.name, d.icon, d.hint, d.section, i + 1],
    );
  }
}
