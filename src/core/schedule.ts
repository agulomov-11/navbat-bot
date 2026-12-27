// Shifokorning ish vaqti va "taxminan soat nechada kiraman?" hisobi.
// Vaqtlar kun boshidan beri o'tgan DAQIQA bilan saqlanadi: 9:00 = 540, 12:30 = 750, 17:00 = 1020.
// Bu faylda baza yo'q, faqat hisob: shuning uchun uni alohida tekshirish oson.

export interface WorkSchedule {
  workStart: number; // ish boshlanishi, masalan 540 (9:00)
  workEnd: number; // ish tugashi, masalan 1020 (17:00)
  lunchStart: number; // obed boshlanishi, masalan 750 (12:30)
  lunchEnd: number; // obed tugashi, masalan 810 (13:30). lunchStart = lunchEnd bo'lsa, obed yo'q
  workDays: string; // ish kunlari: "123456" = dushanbadan shanbagacha (1 = dushanba, 7 = yakshanba)
  visitMinutes: number; // bitta bemorga taxminan necha daqiqa (tarix yig'ilguncha shu ishlatiladi)
}

export const DEFAULT_SCHEDULE: WorkSchedule = {
  workStart: 9 * 60,
  workEnd: 17 * 60,
  lunchStart: 12 * 60 + 30,
  lunchEnd: 13 * 60 + 30,
  workDays: "123456",
  visitMinutes: 20,
};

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

/** Vaqt obedga tushsa, obed tugashiga suradi; ish boshlanmagan bo'lsa, ish boshiga. */
function workingMoment(s: WorkSchedule, minute: number): number {
  let t = Math.max(minute, s.workStart);
  if (t >= s.lunchStart && t < s.lunchEnd) t = s.lunchEnd;
  return t;
}

/**
 * Navbatdagilarning taxminiy kirish vaqtlari.
 * @param nowMin      hozir (kun boshidan daqiqa)
 * @param inRoomFor   xonadagi bemor necha daqiqadan beri ichkarida (hech kim yo'q bo'lsa null)
 * @param avg         bitta bemorga o'rtacha daqiqa
 * @param count       nechta odam uchun hisoblash (0-o'rin = navbatdagi birinchi)
 *
 * Qoida: keyingi bemor oldingisidan "avg" daqiqa keyin kiradi. Agar shu payt obedga to'g'ri
 * kelsa yoki oldingi bemor obedgacha tugamasa, keyingisi obeddan keyin kiradi.
 */
export function estimateStarts(s: WorkSchedule, nowMin: number, inRoomFor: number | null, avg: number, count: number): number[] {
  let start = workingMoment(s, nowMin);
  // Xonada odam bo'lsa, u chiqquncha kutiladi (kamida 3 daqiqa: "hozir chiqadi" deb aldamaslik uchun)
  if (inRoomFor !== null) start = next(s, nowMin, Math.max(avg - inRoomFor, 3));
  const starts: number[] = [];
  for (let i = 0; i < count; i++) {
    starts.push(start);
    start = next(s, start, avg);
  }
  return starts;
}

/** "from" da boshlangan qabul "duration" daqiqadan keyin tugaydi; keyingi bemor qachon kiradi? */
function next(s: WorkSchedule, from: number, duration: number): number {
  const end = from + duration;
  if (from < s.lunchEnd && end >= s.lunchStart && s.lunchEnd > s.lunchStart) return Math.max(end, s.lunchEnd);
  return workingMoment(s, end);
}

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
