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
  /** Bugun hozir: dam olish kuni / ish boshlanmagan / qabulda / obed / ish tugagan */
  dayState: DayState;
  /** Eng yaqin bo'sh vaqt (eng qisqa xizmat uchun, 7 kun ichida). Yo'q bo'lsa null */
  nextFree: { day: string; label: string; time: string } | null;
  /** Bugun bo'sh vaqt qolmagan */
  full: boolean;
}

/** Xizmat: "Plomba qo'yish", taxminan 40 daqiqa. */
export interface Service {
  id: number;
  departmentId: number;
  name: string;
  minutes: number;
}

/** Yozilish ekrani uchun: xizmatlar, kunlar va tanlangan kunning bo'sh vaqtlari. */
export interface BookingOptions {
  services: Service[];
  serviceId: number;
  days: { day: string; short: string; label: string; open: boolean }[];
  day: string;
  slots: string[];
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
  /** Qabul kuni "2026-12-24" */
  day: string;
  /** Bemorga aytilgan qabul vaqti "10:40" */
  startAt: string;
  /** Taxminan necha daqiqa davom etadi */
  minutes: number;
  /** Bugun: shifokor hozirgi holatda taxminan qachon qabul qiladi (kechiksa, startAt dan keyin) */
  etaAt: string | null;
}

/** Bemor ekrani uchun: navbat + shifokor ma'lumoti + oldida necha kishi. */
export interface TicketView extends Ticket {
  doctorName: string;
  departmentName: string;
  room: string;
  doctorOnBreak: boolean;
  /** Oldida kutayotganlar soni (xonadagi odam hisobga kirmaydi). */
  ahead: number;
  /** "Bugun", "Ertaga", "Dushanba, 29-dekabr" */
  dayLabel: string;
  /** Klinikaga shu vaqtgacha kelsin ("10:10") */
  arriveBy: string;
  /** Vaqti ertaroqqa surilgan bo'lsa: eski vaqt (bemor "ulgurmayman" desa, shunga qaytadi) */
  oldStartAt: string | null;
}

export interface DoctorQueue {
  doctor: Doctor;
  current: Ticket | null;
  waiting: Ticket[];
  noShow: Ticket[];
  /** Keyingi kunlarga nechta odam yozilgan */
  upcoming: { day: string; label: string; count: number }[];
}

/**
 * Botdan chatga yuboriladigan xabar.
 * booked  = yozildingiz (kun, vaqt, qachon kelish)
 * remind  = eslatma: 1 soatdan keyin klinikada bo'ling
 * earlier = navbatingiz ertaroq keldi (ulgurmasa, eski vaqtini tanlaydi)
 * later   = shifokor cho'zildi, vaqtingiz surildi, shoshilmang
 * ready   = siz keyingisiz, eshik oldida kuting
 * your_turn = hozir kiring
 * skipped = kelmadi deb belgilandi
 * returned = navbatga qaytarildi
 * cancelled = registratura bekor qildi
 * break / resumed = shifokor tanaffusga chiqdi / qaytdi
 * rate    = qabul tugadi, shifokorni baholang (yulduz tugmalari bilan)
 */
export type NoticeKind =
  | "booked" | "remind" | "earlier" | "later" | "ready" | "your_turn" | "skipped" | "returned" | "cancelled" | "break" | "resumed" | "rate";

export interface Notice {
  telegramId: number;
  kind: NoticeKind;
  ticketId: number;
  number: number;
  room: string;
  doctorName: string;
  ahead: number;
  /** Qabul vaqti "10:40", kuni ("Bugun", "Ertaga"...) va qachon kelish "10:10" */
  startAt?: string;
  dayLabel?: string;
  arriveBy?: string;
  /** "earlier"/"later" uchun: eski vaqt */
  oldStartAt?: string;
}
