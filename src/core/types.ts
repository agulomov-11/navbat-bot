// Dastur bo'ylab ishlatiladigan turlar.

export type Role = "bemor" | "shifokor" | "registratura" | "admin";

export const ROLES: Role[] = ["bemor", "shifokor", "registratura", "admin"];

export interface User {
  id: number;
  telegramId: number;
  fullName: string;
  phone: string | null;
  role: Role;
}

export interface Department {
  id: number;
  name: string;
  icon: string;
  hint: string; // bemorga oddiy izoh, masalan "Tish olish"
  section: string; // bosh sahifadagi katta tugma: "Stomatologiya", "Pediatriya"...
}

export interface Doctor {
  id: number;
  fullName: string;
  departmentId: number;
  departmentName: string;
  room: string;
  userId: number | null;
  /** false bo'lsa: "Bugun qabul yo'q" */
  accepting: boolean;
  onBreak: boolean;
  /** Bugun kutayotganlar soni */
  waiting: number;
  /** Hozir xonada turgan bemorning raqami */
  current: number | null;
  /** Rasm manzili ("/photo/5?v=..."), rasm bo'lmasa null */
  photoUrl: string | null;
  /** O'rtacha baho (masalan 4.8), hali baho bo'lmasa null */
  rating: number | null;
  /** Nechta bemor baho bergan */
  ratingCount: number;
  /** Jami nechta bemorni qabul qilgan (navbati "done") */
  served: number;
  /** Ish vaqti: "09:00" ko'rinishida */
  schedule: ScheduleView;
  /** Bitta bemorga o'rtacha necha daqiqa (oxirgi qabullardan; tarix kam bo'lsa jadvaldagi raqam) */
  avgMinutes: number;
  /** Bugun hozir: dam olish kuni / ish boshlanmagan / qabulda / obed / ish tugagan */
  dayState: DayState;
  /** Hozir navbat olsa, taxminan soat nechada kiradi ("11:20"). Navbat yopiq bo'lsa null */
  nextAt: string | null;
  /** Bugungi ish vaqtiga boshqa bemor sig'maydi */
  full: boolean;
}

export type DayState = "dayoff" | "before" | "open" | "lunch" | "after";

export interface ScheduleView {
  workStart: string;
  workEnd: string;
  lunchStart: string;
  lunchEnd: string;
  /** "123456" = dushanbadan shanbagacha */
  workDays: string;
  /** Matn ko'rinishida: "Du–Sh" */
  daysText: string;
  visitMinutes: number;
}

/** Bemor hali baholamagan qabul: "Qabul qanday o'tdi?" kartasi uchun. */
export interface PendingRating {
  ticketId: number;
  doctorId: number;
  doctorName: string;
  departmentName: string;
  photoUrl: string | null;
}

/** Shifokorning o'zi bergan ariza (admin tasdiqlashini kutadi). */
export interface DoctorRequest {
  id: number;
  fullName: string;
  phone: string | null;
  telegramId: number;
  departmentId: number;
  departmentName: string;
  room: string;
  photoUrl: string | null;
}

/** waiting = kutmoqda, called = xonada, done = qabul tugadi, no_show = kelmadi, cancelled = bekor */
export type TicketStatus = "waiting" | "called" | "done" | "no_show" | "cancelled";

export interface Ticket {
  id: number;
  doctorId: number;
  number: number;
  userId: number | null;
  patientName: string;
  patientPhone: string | null;
  status: TicketStatus;
}

/** Bemor ekrani uchun: navbat + shifokor ma'lumoti + oldida necha kishi. */
export interface TicketView extends Ticket {
  doctorName: string;
  departmentName: string;
  room: string;
  doctorOnBreak: boolean;
  /** Oldida kutayotganlar soni (xonadagi odam hisobga kirmaydi). */
  ahead: number;
  /** Taxminan soat nechada kiradi ("10:40"); xonada bo'lsa null */
  etaAt: string | null;
  /** Taxminan necha daqiqadan keyin kiradi */
  etaMinutes: number | null;
}

export interface DoctorQueue {
  doctor: Doctor;
  current: Ticket | null;
  waiting: Ticket[];
  noShow: Ticket[];
}

/**
 * Botdan chatga yuboriladigan xabar.
 * come    = oldida 2-3 kishi qoldi, klinikaga yetib keling
 * ready   = oldida 0-1 kishi qoldi, eshik oldida kuting
 * your_turn = hozir kiring
 * skipped = kelmadi deb belgilandi
 * returned = navbatga qaytarildi
 * cancelled = registratura bekor qildi
 * break / resumed = shifokor tanaffusga chiqdi / qaytdi
 * rate    = qabul tugadi, shifokorni baholang (yulduz tugmalari bilan)
 */
export type NoticeKind =
  | "come" | "ready" | "your_turn" | "skipped" | "returned" | "cancelled" | "break" | "resumed" | "rate";

export interface Notice {
  telegramId: number;
  kind: NoticeKind;
  ticketId: number;
  number: number;
  room: string;
  doctorName: string;
  ahead: number;
  /** "come" xabari uchun: taxminan necha daqiqadan keyin va soat nechada */
  etaMinutes?: number | null;
  etaAt?: string | null;
}
