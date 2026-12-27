// Shifokorning ish vaqti, bo'sh vaqtlar va kun davomida jadval surilishi.
// Vaqtlar kun boshidan beri o'tgan DAQIQA bilan: 9:00 = 540, 12:30 = 750, 17:00 = 1020.
// Bu faylda baza yo'q, faqat hisob: shuning uchun uni alohida tekshirish oson.

export interface WorkSchedule {
  workStart: number; // ish boshlanishi, masalan 540 (9:00)
  workEnd: number; // ish tugashi, masalan 1020 (17:00)
  lunchStart: number; // obed boshlanishi, masalan 750 (12:30)
  lunchEnd: number; // obed tugashi, masalan 810 (13:30). lunchStart = lunchEnd bo'lsa, obed yo'q
  workDays: string; // ish kunlari: "123456" = dushanbadan shanbagacha (1 = dushanba, 7 = yakshanba)
}

export const DEFAULT_SCHEDULE: WorkSchedule = {
  workStart: 9 * 60,
  workEnd: 17 * 60,
  lunchStart: 12 * 60 + 30,
  lunchEnd: 13 * 60 + 30,
  workDays: "123456",
};

/** Bemor qabul vaqtidan shuncha daqiqa oldin klinikada bo'lsin. */
export const ARRIVE_EARLY = 30;
/** Bo'sh vaqtlar shu qadam bilan ko'rsatiladi: 9:00, 9:15, 9:30... */
export const SLOT_STEP = 15;
/** Ertaroq chaqirish: kamida shuncha daqiqa oldin xabar berilsa (bemor yetib kelishi uchun). */
export const PULL_NOTICE = 60;
/** Ertaroq chaqirish shundan kam foyda bersa, bezovta qilmaymiz. */
export const PULL_MIN_GAIN = 15;
/** Shifokor shuncha daqiqa kechiksa, bemorga "surildi" xabari boradi. */
export const LATE_NOTICE = 25;
/** Necha kun oldinga yozilsa bo'ladi (bugun + 6 kun). */
export const BOOK_DAYS = 7;

/**
 * dayoff = bugun dam olish kuni, before = ish hali boshlanmagan, open = qabul vaqti,
 * lunch = obed, after = bugungi ish tugagan
 */
export type DayState = "dayoff" | "before" | "open" | "lunch" | "after";

/** Toshkentda hozir haftaning qaysi kuni (1-7) va soat nechchi (daqiqada). Toshkent doim UTC+5. */
export function tashkentClock(now: Date): { weekday: number; minutes: number } {
  const t = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return { weekday: t.getUTCDay() === 0 ? 7 : t.getUTCDay(), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

export function dayState(s: WorkSchedule, clock: { weekday: number; minutes: number }): DayState {
  const m = clock.minutes;
  if (!s.workDays.includes(String(clock.weekday))) return "dayoff";
  if (m < s.workStart) return "before";
  if (m >= s.workEnd) return "after";
  if (m >= s.lunchStart && m < s.lunchEnd) return "lunch";
  return "open";
}

// ---------------------------------------------------------------- kunlar

/** "2026-12-24" -> 4 (payshanba). 1 = dushanba ... 7 = yakshanba */
export function weekdayOf(day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** "2026-12-31" + 1 -> "2027-01-01" */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isWorkDay(s: WorkSchedule, day: string): boolean {
  return s.workDays.includes(String(weekdayOf(day)));
}

const WEEKDAYS = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"];
const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentyabr", "oktyabr", "noyabr", "dekabr"];

/** "Bugun", "Ertaga" yoki "Dushanba, 29-dekabr" */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Bugun";
  if (day === addDays(today, 1)) return "Ertaga";
  const [, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(day) - 1]}, ${d}-${MONTHS[m - 1]}`;
}

/** Kun tugmasi uchun qisqa: "Bugun", "Ertaga", "Du 29" */
export function dayShort(day: string, today: string): string {
  if (day === today) return "Bugun";
  if (day === addDays(today, 1)) return "Ertaga";
  return `${WEEKDAYS[weekdayOf(day) - 1].slice(0, 2)} ${Number(day.slice(8))}`;
}

// ---------------------------------------------------------------- bo'sh vaqtlar

/** Obed paytiga to'g'ri kelsa, obed tugashiga; ish boshlanmagan bo'lsa, ish boshiga suradi. */
export function workingMoment(s: WorkSchedule, minute: number): number {
  let t = Math.max(minute, s.workStart);
  if (t >= s.lunchStart && t < s.lunchEnd) t = s.lunchEnd;
  return t;
}

const up5 = (m: number) => Math.ceil(m / 5) * 5;

/**
 * Kunning bo'sh vaqtlari: "minutes" daqiqalik qabul sig'adigan boshlanish vaqtlari.
 * busy = band oraliqlar [boshi, oxiri). from = bundan oldin bo'lmasin (bugun: hozirgi vaqt).
 * Ish vaqtidan chiqmaydi va obedni kesib o'tmaydi.
 */
export function freeSlots(s: WorkSchedule, busy: [number, number][], minutes: number, from = 0): number[] {
  const earliest = up5(Math.max(from, s.workStart));
  const candidates = new Set<number>([earliest, s.lunchEnd]);
  for (let t = s.workStart; t < s.workEnd; t += SLOT_STEP) candidates.add(t);
  // Band vaqt tugashi bilan ham yozilsa bo'ladi (bo'sh joy behuda ketmasin)
  for (const [, end] of busy) candidates.add(up5(end));

  const fits = (t: number) => {
    if (t < earliest || t + minutes > s.workEnd) return false;
    if (s.lunchEnd > s.lunchStart && t < s.lunchEnd && t + minutes > s.lunchStart) return false;
    return busy.every(([a, b]) => t >= b || t + minutes <= a);
  };
  return [...candidates].filter(fits).sort((a, b) => a - b);
}

// ---------------------------------------------------------------- kun davomida surilish

export interface PlanInput {
  /** Hozir (kun boshidan daqiqa) */
  now: number;
  /** Xonadagi bemor: qachon kirgan va qancha davom etishi kerak. Hech kim bo'lmasa null */
  current: { calledAt: number; minutes: number } | null;
  onBreak: boolean;
  /** Bugungi boshqa yozilishlar (tugagan, bekor bo'lgan, xonadagi): kim kimning ketidan yozilganini bilish uchun */
  others: { start: number; minutes: number }[];
  /** Kutayotganlar, vaqti bo'yicha tartibda */
  waiting: { id: number; start: number; minutes: number; noPull: boolean }[];
}

export interface PlanItem {
  id: number;
  /** Bemorga aytilgan vaqt (o'zgargan bo'lsa, yangisi) */
  start: number;
  /** Taxminan qachon kiradi */
  est: number;
  /** Vaqti o'zgardi: ertaroq (oldingilar tez tugadi) yoki kechroq (shifokor cho'zildi) */
  change: { kind: "earlier" | "later"; from: number } | null;
}

/**
 * Bugungi jadvalni hozirgi holatga moslaydi.
 *
 * - Hech kim o'ziga aytilgan vaqtdan OLDIN kirmaydi deb hisoblaymiz.
 * - Oldingi qabul cho'zilsa, keyingilar suriladi; 25 daqiqadan ko'p bo'lsa, bemorga "kechroq" deymiz.
 * - Oldingilar tez tugasa yoki kimdir bekor qilsa, keyingi bemorni ERTAROQ chaqiramiz. Lekin faqat:
 *   yangi vaqtgacha 1 soatdan ko'p bo'lsa (yetib kelishi uchun), kamida 15 daqiqa foyda bo'lsa,
 *   va bemor o'sha vaqtni ataylab tanlamagan bo'lsa (oldingi yozilishning ketidan yozilgan bo'lsa).
 */
export function planDay(s: WorkSchedule, input: PlanInput): PlanItem[] {
  const { now } = input;
  let cursor = now;
  if (input.current) cursor = Math.max(input.current.calledAt + input.current.minutes, now + 3);
  if (input.onBreak) cursor = Math.max(cursor, now + 15);

  // Kim kimning ketidan yozilgan: asl (yozilgandagi) vaqtlar bo'yicha. Shunda bittasi ertaroqqa
  // o'tsa, uning ketidagi ham zanjir bo'lib ertaroqqa o'ta oladi.
  const booked = [...input.others, ...input.waiting];
  const items: PlanItem[] = [];
  for (const w of input.waiting) {
    const earliest = workingMoment(s, Math.max(cursor, now));
    let start = w.start;
    let change: PlanItem["change"] = null;

    // Shu bemordan oldingi yozilishlarning eng kech tugashi
    const before = booked.filter((b) => b !== w && b.start < w.start);
    const anchor = Math.max(s.workStart, ...before.map((b) => b.start + b.minutes));
    const adjacent = w.start - anchor <= SLOT_STEP;
    const target = up5(earliest);
    if (!w.noPull && adjacent && w.start - target >= PULL_MIN_GAIN && target - now >= PULL_NOTICE) {
      change = { kind: "earlier", from: w.start };
      start = target;
    }

    const est = workingMoment(s, Math.max(earliest, start));
    if (est - start >= LATE_NOTICE) {
      change = { kind: "later", from: w.start };
      start = up5(est);
    }
    items.push({ id: w.id, start, est, change });
    cursor = est + w.minutes;
  }
  return items;
}

// ---------------------------------------------------------------- matn

/** 640 -> "10:40" */
export function formatTime(minutes: number): string {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "9:00", "09:00" -> 540. Noto'g'ri bo'lsa null. */
export function parseTime(text: unknown): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

const DAY_NAMES = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];

/** "123456" -> "Du–Sh", "135" -> "Du, Ch, Ju" */
export function formatDays(workDays: string): string {
  const days = [...workDays].map(Number).sort();
  const consecutive = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (consecutive && days.length >= 3) return `${DAY_NAMES[days[0] - 1]}–${DAY_NAMES[days.at(-1)! - 1]}`;
  return days.map((d) => DAY_NAMES[d - 1]).join(", ");
}
