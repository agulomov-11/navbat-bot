// NAVBAT MANTIQI: botning yuragi.
// Bot ham, mini app ham faqat shu klassni chaqiradi. Har amalda kim so'rayotgani
// (telegramId) va uning roli SHU YERDA tekshiriladi, shuning uchun ekrandagi tugmani
// yashirish yetarli emas degan muammo bo'lmaydi.

import type { Db, Sql } from "../db/db.js";
import { AppError } from "./errors.js";
import type {
  BookingOptions,
  Department,
  Doctor,
  DoctorQueue,
  DoctorRequest,
  Notice,
  NoticeKind,
  PendingRating,
  Role,
  Service,
  Ticket,
  TicketView,
  User,
} from "./types.js";
import { ROLES } from "./types.js";
import { parsePhoto } from "./photo.js";
import {
  ARRIVE_EARLY,
  BOOK_DAYS,
  addDays,
  dayLabel,
  dayShort,
  dayState,
  formatDays,
  formatTime,
  freeSlots,
  isWorkDay,
  parseTime,
  planDay,
  tashkentClock,
  type PlanItem,
  type WorkSchedule,
} from "./schedule.js";
import { cleanName, normalizePhone, tashkentDay } from "./util.js";

/** Yozilishda tanlanadigan narsalar. Berilmasa: birinchi xizmat, bugun, eng yaqin bo'sh vaqt. */
export interface BookingChoice {
  serviceId?: number;
  day?: string;
  time?: string;
}

export interface QueueOptions {
  /** .env dagi ADMIN_ID: shu odam doim admin bo'ladi. */
  adminTelegramId?: number | null;
  /** Testlarda vaqtni boshqarish uchun. */
  now?: () => Date;
}

const STAFF: Role[] = ["registratura", "admin"];
/** Qabulgacha shuncha daqiqa qolganda eslatma boradi (30 daqiqa oldin kelishi uchun: 1 soat yo'lga). */
const REMIND_BEFORE = ARRIVE_EARLY + 60;
/** Bitta bemor bir vaqtda nechta faol yozilishga ega bo'la oladi (hamma shifokorlarga). */
const MAX_ACTIVE = 3;
/** Xizmat ro'yxati bo'lmasa, qabul shuncha daqiqa deb olinadi. */
const FALLBACK_MINUTES = 20;
/** Shifokor tugmalarini kim bosa oladi: shifokor, yoki o'zi ham shifokor bo'lgan admin. */
const DOCTOR_ROLES: Role[] = ["shifokor", "admin"];

// ---------- bazadagi qatorni obyektga aylantirish ----------

function toTicket(r: any): Ticket {
  return {
    id: r.id,
    doctorId: r.doctor_id,
    number: r.number,
    userId: r.user_id ?? null,
    patientName: r.patient_name,
    patientPhone: r.patient_phone ?? null,
    status: r.status,
    day: r.day_text,
    startAt: formatTime(r.start_min),
    minutes: r.minutes,
    etaAt: null, // bugungi reja bo'yicha keyin to'ldiriladi
  };
}

function scheduleOf(r: any): WorkSchedule {
  return {
    workStart: r.work_start,
    workEnd: r.work_end,
    lunchStart: r.lunch_start,
    lunchEnd: r.lunch_end,
    workDays: r.work_days,
  };
}

/** Bir kunlik yozilishlar (bazadan): reja va bo'sh vaqtlar shundan hisoblanadi. */
interface DayRow {
  id: number;
  number: number;
  status: string;
  start_min: number;
  minutes: number;
  prev_start_min: number | null;
  no_pull: boolean;
  called_at: Date | string | null;
}

const byStart = (a: DayRow, b: DayRow) => a.start_min - b.start_min || a.number - b.number;

/**
 * Bugungi reja: kim taxminan qachon kiradi, kimning vaqti suriladi.
 * busy = band vaqtlar (yangi yozilish shu oraliqlarga tushmaydi).
 */
function todayPlan(s: WorkSchedule, rows: DayRow[], now: Date, onBreak: boolean) {
  const nowMin = tashkentClock(now).minutes;
  const cur = rows.find((r) => r.status === "called");
  const current = cur
    ? { calledAt: cur.called_at ? tashkentClock(new Date(cur.called_at)).minutes : nowMin, minutes: cur.minutes }
    : null;
  const waiting = rows.filter((r) => r.status === "waiting").sort(byStart);
  const plan = planDay(s, {
    now: nowMin,
    current,
    onBreak,
    others: rows.filter((r) => r.status !== "waiting").map((r) => ({ start: r.start_min, minutes: r.minutes })),
    // Bir kunda bitta "ertaroq keling" taklifi yetarli: bemorni ko'p bezovta qilmaymiz
    waiting: waiting.map((r) => ({
      id: r.id,
      start: r.start_min,
      minutes: r.minutes,
      noPull: r.no_pull || r.prev_start_min != null,
    })),
  });
  const busy: [number, number][] = [];
  if (current) busy.push([current.calledAt, Math.max(current.calledAt + current.minutes, nowMin + 3)]);
  for (const [i, p] of plan.entries()) {
    const w = waiting[i];
    busy.push([Math.min(w.start_min, p.start), p.est + w.minutes]);
    // "Ertaroq" taklif qilingan bemorning eski vaqti ham band: u "ulgurmayman" deyishi mumkin
    if (w.prev_start_min != null) busy.push([w.prev_start_min, w.prev_start_min + w.minutes]);
  }
  return { nowMin, waiting, plan, busy };
}

/** Boshqa kunning band vaqtlari: yozilganlar (va eski vaqtini kutayotganlar). */
function plainBusy(rows: DayRow[]): [number, number][] {
  const busy: [number, number][] = [];
  for (const r of rows) {
    if (r.status !== "waiting" && r.status !== "called") continue;
    busy.push([r.start_min, r.start_min + r.minutes]);
    if (r.prev_start_min != null) busy.push([r.prev_start_min, r.prev_start_min + r.minutes]);
  }
  return busy;
}

interface Availability {
  nextFree: Doctor["nextFree"];
  full: boolean;
}

function toDoctor(r: any, now: Date, avail: Availability): Doctor {
  return {
    id: r.id,
    fullName: r.full_name,
    departmentId: r.department_id,
    departmentName: r.department_name,
    room: r.room,
    userId: r.user_id ?? null,
    accepting: r.accepting,
    onBreak: r.on_break,
    waiting: r.waiting ?? 0,
    current: r.current ?? null,
    photoUrl: photoUrl(r.id, r.photo_v),
    rating: r.rating == null ? null : Number(r.rating),
    ratingCount: r.rating_count ?? 0,
    served: r.served ?? 0,
    schedule: {
      workStart: formatTime(r.work_start),
      workEnd: formatTime(r.work_end),
      lunchStart: formatTime(r.lunch_start),
      lunchEnd: formatTime(r.lunch_end),
      workDays: r.work_days,
      daysText: formatDays(r.work_days),
    },
    dayState: dayState(scheduleOf(r), tashkentClock(now)),
    nextFree: avail.nextFree,
    full: avail.full,
  };
}

/** Rasm manzili. ?v= rasm almashganda telefon eski rasmni ko'rsatmasligi uchun. */
function photoUrl(doctorId: number, version: number | null | undefined): string | null {
  return version == null ? null : `/photo/${doctorId}?v=${version}`;
}

const DOCTOR_SELECT = `
  SELECT d.id, d.full_name, d.department_id, dep.name AS department_name, d.room,
         d.user_id, d.accepting, d.on_break,
         (SELECT count(*)::int FROM tickets t
           WHERE t.doctor_id = d.id AND t.day = $1 AND t.status = 'waiting') AS waiting,
         (SELECT t.number FROM tickets t
           WHERE t.doctor_id = d.id AND t.day = $1 AND t.status = 'called') AS current,
         d.work_start, d.work_end, d.lunch_start, d.lunch_end, d.work_days,
         floor(extract(epoch FROM d.photo_at))::int AS photo_v,
         (SELECT count(*)::int FROM tickets t WHERE t.doctor_id = d.id AND t.status = 'done') AS served,
         (SELECT round(avg(r.stars), 1)::float8 FROM ratings r WHERE r.doctor_id = d.id) AS rating,
         (SELECT count(*)::int FROM ratings r WHERE r.doctor_id = d.id) AS rating_count
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
   WHERE d.active AND d.approved`;

/** Navbat amallari uchun shifokor qatori (rasm baytlarisiz, ular katta). */
const DOCTOR_LOCK_COLUMNS =
  "d.id, d.full_name, d.department_id, d.room, d.user_id, d.accepting, d.on_break, d.active, d.approved, " +
  "d.work_start, d.work_end, d.lunch_start, d.lunch_end, d.work_days";

const DAY_ROW_COLUMNS = "id, number, status, start_min, minutes, prev_start_min, no_pull, called_at";

const TICKET_VIEW_SELECT = `
  SELECT t.*, t.day::text AS day_text, d.full_name AS doctor_name, d.room, d.on_break, dep.name AS department_name,
         (SELECT count(*)::int FROM tickets w
           WHERE w.doctor_id = t.doctor_id AND w.day = t.day AND w.status = 'waiting'
             AND (w.start_min, w.number) < (t.start_min, t.number)) AS ahead
    FROM tickets t
    JOIN doctors d ON d.id = t.doctor_id
    JOIN departments dep ON dep.id = d.department_id`;

function toTicketView(r: any): TicketView {
  return {
    ...toTicket(r),
    doctorName: r.doctor_name,
    departmentName: r.department_name,
    room: r.room,
    doctorOnBreak: r.on_break,
    ahead: r.status === "waiting" ? r.ahead : 0,
    dayLabel: "", // withPlan() to'ldiradi
    arriveBy: formatTime(Math.max(0, r.start_min - ARRIVE_EARLY)),
    oldStartAt: r.prev_start_min == null ? null : formatTime(r.prev_start_min),
  };
}

export class QueueService {
  private readonly now: () => Date;
  private readonly adminTelegramId: number | null;

  constructor(
    private readonly db: Db,
    opts: QueueOptions = {},
  ) {
    this.now = opts.now ?? (() => new Date());
    this.adminTelegramId = opts.adminTelegramId ?? null;
  }

  /** Bugungi kun, Toshkent vaqti bilan. */
  today(): string {
    return tashkentDay(this.now());
  }

  // =====================================================================
  // FOYDALANUVCHI
  // =====================================================================

  /** "Tanishib olaylik" ekrani: ism va telefonni saqlaydi (yoki yangilaydi). */
  async register(telegramId: number, input: { fullName: string; phone: string }): Promise<User> {
    const fullName = cleanName(input.fullName);
    if (!fullName) throw new AppError("BAD_INPUT", "Ism va familiyani to\u2018liq yozing.");
    const phone = normalizePhone(input.phone);
    if (!phone) throw new AppError("BAD_INPUT", "Telefon raqami noto\u2018g\u2018ri. Masalan: +998 90 555 01 23");

    const role: Role = this.isEnvAdmin(telegramId) ? "admin" : "bemor";
    const { rows } = await this.db.query(
      `INSERT INTO users (telegram_id, full_name, phone, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (telegram_id) DO UPDATE
         SET full_name = EXCLUDED.full_name,
             phone     = EXCLUDED.phone,
             role      = CASE WHEN EXCLUDED.role = 'admin' THEN 'admin' ELSE users.role END
       RETURNING *`,
      [telegramId, fullName, phone, role],
    );
    return this.toUser(rows[0]);
  }

  /** Ro'yxatdan o'tmagan bo'lsa null. */
  async getUser(telegramId: number): Promise<User | null> {
    const { rows } = await this.db.query(`SELECT * FROM users WHERE telegram_id = $1`, [telegramId]);
    return rows[0] ? this.toUser(rows[0]) : null;
  }

  // =====================================================================
  // RO'YXATLAR (hamma ko'ra oladi)
  // =====================================================================

  async listDepartments(): Promise<Department[]> {
    const { rows } = await this.db.query(`SELECT id, name, icon, hint, section FROM departments ORDER BY sort, name`);
    return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon, hint: r.hint, section: r.section }));
  }

  /** Shifokorlar va har birida bugun nechta odam kutayotgani. */
  async listDoctors(departmentId?: number): Promise<Doctor[]> {
    const { rows } = await this.db.query(
      // Avval qabul qilayotganlar, keyin tanaffusdagi va "bugun qabul yo'q"lar
      `${DOCTOR_SELECT} AND ($2::int IS NULL OR d.department_id = $2)
       ORDER BY (d.accepting AND NOT d.on_break) DESC, d.full_name`,
      [this.today(), departmentId ?? null],
    );
    const avail = await this.availability(this.db, rows);
    return rows.map((r) => toDoctor(r, this.now(), avail.get(r.id)!));
  }

  async getDoctor(doctorId: number): Promise<Doctor> {
    return this.loadDoctor(this.db, doctorId, this.today());
  }

  /** Yo'nalishning xizmatlari (plomba, tish olish...) va ularning taxminiy vaqti. */
  async listServices(departmentId?: number): Promise<Service[]> {
    const { rows } = await this.db.query(
      `SELECT id, department_id, name, minutes FROM services
        WHERE active AND ($1::int IS NULL OR department_id = $1) ORDER BY department_id, sort, id`,
      [departmentId ?? null],
    );
    return rows.map((r) => ({ id: r.id, departmentId: r.department_id, name: r.name, minutes: r.minutes }));
  }

  /**
   * Yozilish ekrani: shifokorning xizmatlari, 7 kun va tanlangan kunning bo'sh vaqtlari.
   * Kun berilmasa: bo'sh vaqti bor birinchi kun.
   */
  async bookingOptions(doctorId: number, opts: { serviceId?: number; day?: string } = {}): Promise<BookingOptions> {
    const { rows } = await this.db.query(
      `SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE id = $1 AND active AND approved`,
      [doctorId],
    );
    const doctor = rows[0];
    if (!doctor) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    const services = await this.listServices(doctor.department_id);
    const service = services.find((x) => x.id === opts.serviceId) ?? services[0];
    const minutes = service?.minutes ?? FALLBACK_MINUTES;

    const today = this.today();
    const s = scheduleOf(doctor);
    const days: BookingOptions["days"] = [];
    const slotsOf = new Map<string, number[]>();
    for (let i = 0; i < BOOK_DAYS; i++) {
      const day = addDays(today, i);
      let open = doctor.user_id != null && isWorkDay(s, day);
      if (open && i === 0) open = doctor.accepting && !doctor.on_break;
      if (open) {
        const slots = freeSlots(s, await this.busyOn(this.db, doctor, day), minutes, this.fromMinute(day));
        slotsOf.set(day, slots);
        open = slots.length > 0;
      }
      days.push({ day, short: dayShort(day, today), label: dayLabel(day, today), open });
    }
    const day = days.find((d) => d.day === opts.day)?.day ?? days.find((d) => d.open)?.day ?? today;
    return {
      services,
      serviceId: service?.id ?? 0,
      days,
      day,
      slots: (slotsOf.get(day) ?? []).map(formatTime),
    };
  }

  // =====================================================================
  // BEMOR
  // =====================================================================

  /**
   * Bemor o'zi vaqtga yoziladi: xizmat (qancha davom etishi uchun), kun va vaqt.
   * Berilmasa: birinchi xizmat ("Ko'rik"), bugun, eng yaqin bo'sh vaqt.
   */
  async takeTicket(telegramId: number, doctorId: number, opts: BookingChoice = {}): Promise<TicketView> {
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      const ticketId = await this.createTicket(tx, doctorId, {
        ...opts,
        userId: user.id,
        name: user.fullName,
        phone: user.phone,
        createdBy: user.id,
        selfService: true,
      });
      return this.loadTicketView(tx, ticketId);
    });
  }

  /** Bemorning yozilishlari: bugungi (kutayotgan, xonadagi, "kelmadi") va keyingi kunlardagi. */
  async myTickets(telegramId: number): Promise<TicketView[]> {
    const user = await this.actor(this.db, telegramId);
    const { rows } = await this.db.query(
      `${TICKET_VIEW_SELECT}
       WHERE t.user_id = $1
         AND ((t.day = $2 AND t.status IN ('waiting', 'called', 'no_show'))
           OR (t.day > $2 AND t.status = 'waiting'))
       ORDER BY t.day, t.start_min`,
      [user.id, this.today()],
    );
    return this.withPlan(this.db, rows.map(toTicketView));
  }

  /**
   * Bemor "ertaroq keling" xabariga "Ulgurmayman" desa: eski vaqti qaytadi
   * va bugun boshqa ertaroqqa chaqirilmaydi.
   */
  async keepOldTime(telegramId: number, ticketId: number): Promise<TicketView> {
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      await this.lockDoctorOfTicket(tx, ticketId);
      const t = await this.lockTicket(tx, ticketId);
      if (t.user_id !== user.id) throw new AppError("FORBIDDEN", "Bu sizning navbatingiz emas.");
      if (t.status !== "waiting" || t.prev_start_min == null) {
        throw new AppError("NOTHING_TO_DO", "Vaqtingiz o\u2018zgarmagan.");
      }
      await tx.query(
        `UPDATE tickets SET start_min = prev_start_min, prev_start_min = NULL, no_pull = true WHERE id = $1`,
        [t.id],
      );
      return this.loadTicketView(tx, t.id);
    });
  }

  /** Navbatni bekor qilish: bemor o'zinikini, registratura va admin istalganini. */
  async cancelTicket(telegramId: number, ticketId: number): Promise<Notice[]> {
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      const doctor = await this.lockDoctorOfTicket(tx, ticketId);
      const t = await this.lockTicket(tx, ticketId);

      const own = t.user_id === user.id;
      if (!own && !STAFF.includes(user.role)) {
        throw new AppError("FORBIDDEN", "Bu navbatni bekor qilishga ruxsatingiz yo\u2018q.");
      }
      if (t.status !== "waiting" && t.status !== "called") {
        throw new AppError("NOTHING_TO_DO", "Bu navbat allaqachon yopilgan.");
      }

      await tx.query(
        `UPDATE tickets SET status = 'cancelled', finished_at = $2, prev_start_min = NULL WHERE id = $1`,
        [t.id, this.now()],
      );

      const notices: Notice[] = [];
      if (!own && t.telegram_id != null) {
        notices.push(this.notice(t, doctor, "cancelled", 0));
      }
      notices.push(...(await this.replan(tx, doctor, t.day_text)));
      return notices;
    });
  }

  // =====================================================================
  // REGISTRATURA
  // =====================================================================

  /** Telefoni yo'q (yoki botdan foydalanmaydigan) bemorga navbat yozish. */
  async takeTicketForWalkIn(
    telegramId: number,
    doctorId: number,
    patient: { fullName: string; phone?: string | null } & BookingChoice,
  ): Promise<TicketView> {
    const name = cleanName(patient.fullName);
    if (!name) throw new AppError("BAD_INPUT", "Bemorning ism va familiyasini yozing.");
    let phone: string | null = null;
    if (patient.phone && patient.phone.trim() !== "") {
      phone = normalizePhone(patient.phone);
      if (!phone) throw new AppError("BAD_INPUT", "Telefon raqami noto\u2018g\u2018ri. Bo\u2018lmasa, bo\u2018sh qoldiring.");
    }

    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      this.requireRole(user, STAFF);
      const ticketId = await this.createTicket(tx, doctorId, {
        serviceId: patient.serviceId,
        day: patient.day,
        time: patient.time,
        userId: null,
        name,
        phone,
        createdBy: user.id,
        selfService: false, // registratura odamni ko'rib turibdi: kun to'lsa ham yoza oladi
      });
      return this.loadTicketView(tx, ticketId);
    });
  }

  /**
   * Bitta shifokorning bugungi navbati.
   * Shifokor faqat o'zinikini ko'radi (doctorId bermasa ham bo'ladi),
   * registratura va admin istalganini.
   */
  async doctorQueue(telegramId: number, doctorId?: number): Promise<DoctorQueue> {
    const user = await this.actor(this.db, telegramId);
    const day = this.today();
    let id = doctorId;

    if (user.role === "shifokor") {
      const own = await this.ownDoctorId(this.db, user);
      if (id !== undefined && id !== own) {
        throw new AppError("FORBIDDEN", "Faqat o\u2018z navbatingizni ko\u2018ra olasiz.");
      }
      id = own;
    } else {
      this.requireRole(user, STAFF);
      // Admin o'zi ham shifokor bo'lsa, doctorId bermasa o'z navbati ochiladi.
      if (id === undefined) {
        if (user.role !== "admin") throw new AppError("BAD_INPUT", "Shifokorni tanlang.");
        id = await this.ownDoctorId(this.db, user);
      }
    }

    const doctor = await this.loadDoctor(this.db, id, day);
    const { rows } = await this.db.query(
      `SELECT *, day::text AS day_text FROM tickets
        WHERE doctor_id = $1 AND day = $2 AND status IN ('waiting', 'called', 'no_show')
        ORDER BY start_min, number`,
      [id, day],
    );
    const tickets = rows.map(toTicket);
    const { rows: dayRows } = await this.db.query(
      `SELECT ${DAY_ROW_COLUMNS} FROM tickets WHERE doctor_id = $1 AND day = $2`,
      [id, day],
    );
    const plan = todayPlan(scheduleOf(await this.doctorRow(this.db, id)), dayRows, this.now(), doctor.onBreak);
    for (const t of tickets) {
      const p = plan.plan.find((x) => x.id === t.id);
      if (p) t.etaAt = formatTime(p.est);
    }
    // Keyingi kunlarga nechta odam yozilgan
    const { rows: ahead } = await this.db.query(
      `SELECT day::text AS day, count(*)::int AS n FROM tickets
        WHERE doctor_id = $1 AND day > $2 AND status = 'waiting' GROUP BY day ORDER BY day`,
      [id, day],
    );
    return {
      doctor,
      current: tickets.find((t) => t.status === "called") ?? null,
      waiting: tickets.filter((t) => t.status === "waiting"),
      noShow: tickets.filter((t) => t.status === "no_show"),
      upcoming: ahead.map((r) => ({ day: r.day, label: dayLabel(r.day, day), count: r.n })),
    };
  }

  /**
   * "Kelmadi" bo'lgan bemorni navbatga qaytarish.
   * Shifokor o'z bemorini darrov, registratura va admin istalgan vaqtda qaytaradi.
   * Qaytarilgan bemor raqami kichik bo'lgani uchun keyingi bo'lib chaqiriladi.
   */
  async returnTicket(telegramId: number, ticketId: number): Promise<Notice[]> {
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      const doctor = await this.lockDoctorOfTicket(tx, ticketId);

      if (user.role === "shifokor") {
        if (doctor.user_id !== user.id) throw new AppError("FORBIDDEN", "Bu boshqa shifokorning bemori.");
      } else {
        this.requireRole(user, STAFF);
      }

      const day = this.today();
      const t = await this.lockTicket(tx, ticketId);
      if (t.status !== "no_show" || t.day_text !== day) {
        throw new AppError("NOTHING_TO_DO", "Faqat bugun \u201Ckelmadi\u201D bo\u2018lgan navbatni qaytarish mumkin.");
      }
      if (t.user_id != null) {
        const { rows } = await tx.query(
          `SELECT number FROM tickets
            WHERE doctor_id = $1 AND day = $2 AND user_id = $3 AND status IN ('waiting', 'called')`,
          [doctor.id, day, t.user_id],
        );
        if (rows[0]) {
          throw new AppError("ALREADY_IN_QUEUE", `Bu bemor shu shifokorga yangi navbat olgan: ${rows[0].number}-raqam.`);
        }
      }

      await tx.query(
        `UPDATE tickets SET status = 'waiting', notified_3 = true, notified_1 = true, finished_at = NULL
          WHERE id = $1`,
        [t.id],
      );

      const notices: Notice[] = [];
      if (t.telegram_id != null) notices.push(this.notice(t, doctor, "returned", 0));
      notices.push(...(await this.replan(tx, doctor, day)));
      return notices;
    });
  }

  // =====================================================================
  // SHIFOKOR
  // =====================================================================

  /** Shifokorning o'z profili. */
  async myDoctor(telegramId: number): Promise<Doctor> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, DOCTOR_ROLES);
    const id = await this.ownDoctorId(this.db, user);
    return this.loadDoctor(this.db, id, this.today());
  }

  /** "Keyingisi": xonadagi bemor qabuldan chiqadi, navbatdagi birinchi chaqiriladi. */
  async callNext(telegramId: number): Promise<{ current: Ticket | null; notices: Notice[] }> {
    return this.db.transaction(async (tx) => {
      const doctor = await this.lockOwnDoctor(tx, telegramId);
      const day = this.today();
      const { rows } = await tx.query(
        `UPDATE tickets t SET status = 'done', finished_at = $3
          WHERE doctor_id = $1 AND day = $2 AND status = 'called'
          RETURNING t.*, t.day::text AS day_text, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
        [doctor.id, day, this.now()],
      );
      // Qabuldan chiqqan bemorga: "Shifokorni baholang" (o'zini o'zi qabul qilgan shifokorga emas)
      const first: Notice[] = [];
      const finished = rows[0];
      if (finished && finished.telegram_id != null && finished.user_id !== doctor.user_id) {
        first.push(this.notice(finished, doctor, "rate", 0));
      }
      return this.callFirstWaiting(tx, doctor, day, first);
    });
  }

  /** "Kelmadi": xonaga chaqirilgan bemor kelmadi, keyingisi chaqiriladi. */
  async markNoShow(telegramId: number): Promise<{ skipped: Ticket; current: Ticket | null; notices: Notice[] }> {
    return this.db.transaction(async (tx) => {
      const doctor = await this.lockOwnDoctor(tx, telegramId);
      const day = this.today();
      const { rows } = await tx.query(
        `UPDATE tickets t SET status = 'no_show', finished_at = $3
          FROM (SELECT id FROM tickets WHERE doctor_id = $1 AND day = $2 AND status = 'called') c
         WHERE t.id = c.id
         RETURNING t.*, t.day::text AS day_text, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
        [doctor.id, day, this.now()],
      );
      const skipped = rows[0];
      if (!skipped) throw new AppError("NOTHING_TO_DO", "Hozir xonaga hech kim chaqirilmagan.");

      const first: Notice[] = [];
      if (skipped.telegram_id != null) first.push(this.notice(skipped, doctor, "skipped", 0));
      const result = await this.callFirstWaiting(tx, doctor, day, first);
      return { skipped: toTicket(skipped), ...result };
    });
  }

  /** "Tanaffus" / "Qabulni davom ettirish". Kutayotganlarga xabar boradi. */
  async setBreak(telegramId: number, onBreak: boolean): Promise<Notice[]> {
    return this.db.transaction(async (tx) => {
      const doctor = await this.lockOwnDoctor(tx, telegramId);
      if (doctor.on_break === onBreak) return [];
      await tx.query(`UPDATE doctors SET on_break = $2 WHERE id = $1`, [doctor.id, onBreak]);

      const { rows } = await tx.query(
        `SELECT t.*, u.telegram_id FROM tickets t JOIN users u ON u.id = t.user_id
          WHERE t.doctor_id = $1 AND t.day = $2 AND t.status = 'waiting'
          ORDER BY t.start_min, t.number`,
        [doctor.id, this.today()],
      );
      return rows.map((r, i) => this.notice(r, doctor, onBreak ? "break" : "resumed", i));
    });
  }

  /** "Bugun qabul yo'q" ni yoqish/o'chirish. Shifokor o'zi yoki admin. */
  async setAccepting(telegramId: number, doctorId: number, accepting: boolean): Promise<void> {
    const user = await this.actor(this.db, telegramId);
    if (user.role === "shifokor") {
      if ((await this.ownDoctorId(this.db, user)) !== doctorId) {
        throw new AppError("FORBIDDEN", "Faqat o\u2018z qabulingizni o\u2018zgartira olasiz.");
      }
    } else {
      this.requireRole(user, ["admin"]);
    }
    const { rows } = await this.db.query(
      `UPDATE doctors SET accepting = $2 WHERE id = $1 AND active AND approved RETURNING id`,
      [doctorId, accepting],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
  }

  // =====================================================================
  // ADMIN
  // =====================================================================

  async addDepartment(telegramId: number, name: string, icon = "tish"): Promise<Department> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const clean = cleanName(name);
    if (!clean) throw new AppError("BAD_INPUT", "Bo\u2018lim nomini yozing.");
    const { rows } = await this.db.query(
      `INSERT INTO departments (name, icon, sort)
       VALUES ($1, $2, (SELECT coalesce(max(sort), 0) + 1 FROM departments))
       ON CONFLICT (name) DO UPDATE SET icon = EXCLUDED.icon
       RETURNING id, name, icon, hint, section`,
      [clean, icon],
    );
    await this.db.query(
      `INSERT INTO services (department_id, name, minutes) VALUES ($1, 'Ko\u2018rik', $2) ON CONFLICT DO NOTHING`,
      [rows[0].id, FALLBACK_MINUTES],
    );
    return rows[0];
  }

  async addDoctor(
    telegramId: number,
    input: { fullName: string; departmentId: number; room: string },
  ): Promise<Doctor> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const fullName = cleanName(input.fullName);
    if (!fullName) throw new AppError("BAD_INPUT", "Shifokorning ism va familiyasini yozing.");
    const room = this.cleanRoom(input.room);

    const dep = await this.db.query(`SELECT id FROM departments WHERE id = $1`, [input.departmentId]);
    if (!dep.rows[0]) throw new AppError("NOT_FOUND", "Bo\u2018lim topilmadi.");

    const { rows } = await this.db.query(
      `INSERT INTO doctors (full_name, department_id, room) VALUES ($1, $2, $3) RETURNING id`,
      [fullName, input.departmentId, room],
    );
    return this.loadDoctor(this.db, rows[0].id, this.today());
  }

  /** Shifokorni ro'yxatdan olib tashlash (eski navbatlar tarixda qoladi). */
  async removeDoctor(telegramId: number, doctorId: number): Promise<void> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const { rows } = await this.db.query(
      `UPDATE doctors SET active = false, user_id = NULL WHERE id = $1 AND active RETURNING user_id`,
      [doctorId],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
  }

  /** "Rol berish" ekrani: xodimni telefoni bo'yicha topish. */
  async findUserByPhone(telegramId: number, phoneInput: string): Promise<User> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const phone = normalizePhone(phoneInput);
    if (!phone) throw new AppError("BAD_INPUT", "Telefon raqami noto\u2018g\u2018ri.");
    const { rows } = await this.db.query(`SELECT * FROM users WHERE phone = $1 ORDER BY id`, [phone]);
    if (rows.length === 0) {
      throw new AppError(
        "NOT_FOUND",
        "Bu raqam bilan hech kim ro\u2018yxatdan o\u2018tmagan. Xodim avval botga kirib, ism va telefonini yozsin.",
      );
    }
    if (rows.length > 1) {
      throw new AppError("BAD_INPUT", "Bu raqam bilan bir nechta odam bor. Xodim o\u2018z raqamini yozganini tekshiring.");
    }
    return this.toUser(rows[0]);
  }

  /**
   * Rol berish. Shifokor roli uchun qaysi shifokor profiliga ulanishi (doctorId) kerak.
   * Faqat admin qila oladi.
   */
  async setRole(
    telegramId: number,
    input: { userId: number; role: Role; doctorId?: number },
  ): Promise<User> {
    if (!ROLES.includes(input.role)) throw new AppError("BAD_INPUT", "Bunday rol yo\u2018q.");

    return this.db.transaction(async (tx) => {
      const admin = await this.actor(tx, telegramId);
      this.requireRole(admin, ["admin"]);

      const { rows } = await tx.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [input.userId]);
      if (!rows[0]) throw new AppError("NOT_FOUND", "Xodim topilmadi.");
      const target = rows[0];
      if (target.id === admin.id && input.role !== "admin") {
        throw new AppError("FORBIDDEN", "O\u2018zingizni admin rolidan olib bo\u2018lmaydi.");
      }
      if (this.isEnvAdmin(Number(target.telegram_id)) && input.role !== "admin") {
        throw new AppError("FORBIDDEN", "Bosh admin (ADMIN_ID) rolini o\u2018zgartirib bo\u2018lmaydi.");
      }

      // Shifokor yoki admin bo'lmasa, shifokor profilidan uziladi.
      // Admin rolida bog'lanish saqlanadi: admin o'zi ham qabul qilishi mumkin.
      if (input.role !== "admin") {
        await tx.query(`UPDATE doctors SET user_id = NULL WHERE user_id = $1`, [target.id]);
      }

      if (input.role === "shifokor") {
        if (input.doctorId === undefined) throw new AppError("BAD_INPUT", "Qaysi shifokor ekanini tanlang.");
        const d = await tx.query(`SELECT id, user_id FROM doctors WHERE id = $1 AND active AND approved FOR UPDATE`, [
          input.doctorId,
        ]);
        if (!d.rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
        if (d.rows[0].user_id != null) {
          throw new AppError("BAD_INPUT", "Bu shifokor profiliga boshqa xodim ulangan.");
        }
        await tx.query(`UPDATE doctors SET user_id = $2 WHERE id = $1`, [input.doctorId, target.id]);
      }

      const upd = await tx.query(`UPDATE users SET role = $2 WHERE id = $1 RETURNING *`, [target.id, input.role]);
      return this.toUser(upd.rows[0]);
    });
  }

  /** Bemor bo'lmagan hamma xodimlar. */
  async listStaff(telegramId: number): Promise<User[]> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const { rows } = await this.db.query(`SELECT * FROM users WHERE role <> 'bemor' ORDER BY role, full_name`);
    return rows.map((r) => this.toUser(r));
  }

  // =====================================================================
  // SHIFOKOR O'ZI RO'YXATDAN O'TISHI
  // Shifokor ism, bo'lim va xonani o'zi tanlaydi, lekin rolni baribir admin beradi:
  // ariza adminga boradi, admin "Tasdiqlash" bosgandagina shifokor tugmalari ochiladi.
  // =====================================================================

  /** Shifokor arizasi. Admin o'zi ariza bersa, darrov tasdiqlanadi. */
  async requestDoctor(
    telegramId: number,
    input: { departmentId: number; room: string; photo?: string },
  ): Promise<{ request: DoctorRequest; approved: boolean }> {
    const room = this.cleanRoom(input.room);
    const photo = input.photo ? parsePhoto(input.photo) : null;
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      if (user.role !== "bemor" && user.role !== "admin") {
        throw new AppError("BAD_INPUT", "Siz allaqachon xodimsiz. Rolni o\u2018zgartirish uchun adminga ayting.");
      }
      const dep = await tx.query(`SELECT id FROM departments WHERE id = $1`, [input.departmentId]);
      if (!dep.rows[0]) throw new AppError("NOT_FOUND", "Bo\u2018lim topilmadi.");

      const { rows } = await tx.query(
        `SELECT id, approved FROM doctors WHERE user_id = $1 AND active FOR UPDATE`,
        [user.id],
      );
      const existing = rows[0];
      if (existing?.approved) {
        throw new AppError("BAD_INPUT", "Siz allaqachon shifokor sifatida ro\u2018yxatdasiz.");
      }

      const approved = user.role === "admin";
      let id: number;
      if (existing) {
        await tx.query(`UPDATE doctors SET department_id = $2, room = $3, full_name = $4 WHERE id = $1`, [
          existing.id,
          input.departmentId,
          room,
          user.fullName,
        ]);
        id = existing.id;
      } else {
        const ins = await tx.query(
          `INSERT INTO doctors (full_name, department_id, room, user_id, approved)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [user.fullName, input.departmentId, room, user.id, approved],
        );
        id = ins.rows[0].id;
      }
      if (photo) await tx.query(`UPDATE doctors SET photo = $2, photo_at = now() WHERE id = $1`, [id, photo]);
      return { request: await this.loadRequest(tx, id), approved };
    });
  }

  /** Foydalanuvchining tasdiqlanmagan arizasi (bo'lmasa null). */
  async myDoctorRequest(telegramId: number): Promise<DoctorRequest | null> {
    const user = await this.getUser(telegramId);
    if (!user) return null;
    const { rows } = await this.db.query(
      `SELECT id FROM doctors WHERE user_id = $1 AND active AND NOT approved`,
      [user.id],
    );
    return rows[0] ? this.loadRequest(this.db, rows[0].id) : null;
  }

  /** Foydalanuvchiga ulangan, tasdiqlangan shifokor profili (bo'lmasa null). */
  async myDoctorProfile(telegramId: number): Promise<Doctor | null> {
    const user = await this.getUser(telegramId);
    if (!user || !DOCTOR_ROLES.includes(user.role)) return null;
    const { rows } = await this.db.query(`SELECT id FROM doctors WHERE user_id = $1 AND active AND approved`, [
      user.id,
    ]);
    return rows[0] ? this.loadDoctor(this.db, rows[0].id, this.today()) : null;
  }

  async listDoctorRequests(telegramId: number): Promise<DoctorRequest[]> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const { rows } = await this.db.query(
      `SELECT id FROM doctors WHERE active AND NOT approved AND user_id IS NOT NULL ORDER BY created_at`,
    );
    const list: DoctorRequest[] = [];
    for (const r of rows) list.push(await this.loadRequest(this.db, r.id));
    return list;
  }

  /** Admin arizani tasdiqlaydi: shifokor ro'yxatga chiqadi va unga shifokor roli beriladi. */
  async approveDoctor(telegramId: number, doctorId: number): Promise<DoctorRequest> {
    return this.db.transaction(async (tx) => {
      const admin = await this.actor(tx, telegramId);
      this.requireRole(admin, ["admin"]);
      const request = await this.lockPendingRequest(tx, doctorId);
      await tx.query(`UPDATE doctors SET approved = true WHERE id = $1`, [doctorId]);
      await tx.query(
        `UPDATE users SET role = 'shifokor' WHERE telegram_id = $1 AND role = 'bemor'`,
        [request.telegramId],
      );
      return request;
    });
  }

  /** Admin arizani rad etadi: ariza o'chiriladi, odam bemor bo'lib qoladi. */
  async rejectDoctor(telegramId: number, doctorId: number): Promise<DoctorRequest> {
    return this.db.transaction(async (tx) => {
      const admin = await this.actor(tx, telegramId);
      this.requireRole(admin, ["admin"]);
      const request = await this.lockPendingRequest(tx, doctorId);
      await tx.query(`DELETE FROM doctors WHERE id = $1`, [doctorId]);
      return request;
    });
  }

  /** Hamma adminlarning Telegram ID lari (arizalar haqida xabar yuborish uchun). */
  async adminTelegramIds(): Promise<number[]> {
    const { rows } = await this.db.query(`SELECT telegram_id FROM users WHERE role = 'admin'`);
    const ids = new Set(rows.map((r) => Number(r.telegram_id)));
    if (this.adminTelegramId !== null) ids.add(this.adminTelegramId);
    return [...ids];
  }

  // =====================================================================
  // ISH VAQTI
  // =====================================================================

  /**
   * Ish vaqti, obed, ish kunlari va bitta bemorga taxminiy vaqt.
   * doctorId berilmasa: o'z jadvali. Boshqa shifokorniki faqat admin.
   */
  async setSchedule(
    telegramId: number,
    input: { workStart: string; workEnd: string; lunchStart: string; lunchEnd: string; workDays: string },
    doctorId?: number,
  ): Promise<Doctor> {
    const workStart = parseTime(input.workStart);
    const workEnd = parseTime(input.workEnd);
    let lunchStart = parseTime(input.lunchStart);
    let lunchEnd = parseTime(input.lunchEnd);
    if (workStart === null || workEnd === null) throw new AppError("BAD_INPUT", "Ish vaqtini to\u2018g\u2018ri yozing. Masalan: 09:00");
    if (workEnd - workStart < 60) throw new AppError("BAD_INPUT", "Ish tugashi boshlanishidan kamida 1 soat keyin bo\u2018lsin.");
    if (lunchStart === null || lunchEnd === null || lunchStart === lunchEnd) {
      lunchStart = lunchEnd = workEnd; // obed yo'q
    } else if (!(workStart < lunchStart && lunchStart < lunchEnd && lunchEnd < workEnd)) {
      throw new AppError("BAD_INPUT", "Obed ish vaqti ichida bo\u2018lsin. Masalan: 12:30 dan 13:30 gacha.");
    }
    const workDays = [...new Set(String(input.workDays ?? "").replace(/[^1-7]/g, ""))].sort().join("");
    if (!workDays) throw new AppError("BAD_INPUT", "Kamida bitta ish kunini tanlang.");

    const user = await this.actor(this.db, telegramId);
    let id = doctorId;
    if (id === undefined) {
      this.requireRole(user, DOCTOR_ROLES);
      id = await this.ownDoctorId(this.db, user);
    } else {
      this.requireRole(user, ["admin"]);
    }
    const { rows } = await this.db.query(
      `UPDATE doctors SET work_start = $2, work_end = $3, lunch_start = $4, lunch_end = $5, work_days = $6
        WHERE id = $1 AND active RETURNING id`,
      [id, workStart, workEnd, lunchStart, lunchEnd, workDays],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    return this.loadDoctor(this.db, id, this.today());
  }

  /**
   * Har daqiqada chaqiriladi: bugungi jadvallarni hozirgi holatga moslaydi.
   * Eslatma ("1 soatdan keyin klinikada bo'ling"), "ertaroq keldi", "surildi", "siz keyingisiz"
   * xabarlari shu yerda paydo bo'ladi. Har xabar bir marta boradi.
   */
  async tick(): Promise<Notice[]> {
    const day = this.today();
    const { rows } = await this.db.query(
      `SELECT DISTINCT doctor_id FROM tickets WHERE day = $1 AND status = 'waiting'`,
      [day],
    );
    const notices: Notice[] = [];
    for (const r of rows) {
      notices.push(
        ...(await this.db.transaction(async (tx) => {
          const { rows: d } = await tx.query(
            `SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE id = $1 AND active AND approved FOR UPDATE`,
            [r.doctor_id],
          );
          return d[0] ? this.replan(tx, d[0], day) : [];
        })),
      );
    }
    return notices;
  }

  /**
   * Qabul qancha davom etishini o'zgartirish. Shifokor bemorni ko'rib, "bu 1 soat oladi" desa
   * yoki ichkaridagi bemor cho'zilsa ("+15 daqiqa"). Keyingilarning vaqti shunga qarab suriladi.
   */
  async setTicketMinutes(telegramId: number, ticketId: number, minutes: number): Promise<Notice[]> {
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      throw new AppError("BAD_INPUT", "5 daqiqadan 4 soatgacha vaqt tanlang.");
    }
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      const doctor = await this.lockDoctorOfTicket(tx, ticketId);
      if (doctor.user_id !== user.id) this.requireRole(user, STAFF);
      const t = await this.lockTicket(tx, ticketId);
      if ((t.status !== "waiting" && t.status !== "called") || t.day_text < this.today()) {
        throw new AppError("NOTHING_TO_DO", "Bu navbat allaqachon yopilgan.");
      }
      await tx.query(`UPDATE tickets SET minutes = $2 WHERE id = $1`, [t.id, minutes]);
      return this.replan(tx, doctor, t.day_text);
    });
  }

  // =====================================================================
  // XIZMATLAR (admin): nima qilinadi va taxminan qancha vaqt oladi
  // =====================================================================

  async saveService(
    telegramId: number,
    input: { id?: number; departmentId: number; name: string; minutes: number },
  ): Promise<Service> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const name = cleanName(input.name);
    if (!name) throw new AppError("BAD_INPUT", "Xizmat nomini yozing. Masalan: Plomba qo\u2018yish");
    const minutes = Number(input.minutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      throw new AppError("BAD_INPUT", "Vaqt 5 daqiqadan 4 soatgacha bo\u2018lsin.");
    }
    try {
      const { rows } = input.id
        ? await this.db.query(
            `UPDATE services SET name = $2, minutes = $3, active = true WHERE id = $1 RETURNING *`,
            [input.id, name, minutes],
          )
        : await this.db.query(
            `INSERT INTO services (department_id, name, minutes, sort)
             VALUES ($1, $2, $3, (SELECT coalesce(max(sort), 0) + 1 FROM services WHERE department_id = $1))
             ON CONFLICT (department_id, name) DO UPDATE SET minutes = EXCLUDED.minutes, active = true
             RETURNING *`,
            [input.departmentId, name, minutes],
          );
      if (!rows[0]) throw new AppError("NOT_FOUND", "Xizmat topilmadi.");
      const r = rows[0];
      return { id: r.id, departmentId: r.department_id, name: r.name, minutes: r.minutes };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const msg = String((err as Error).message);
      if (msg.includes("foreign key")) throw new AppError("NOT_FOUND", "Bo\u2018lim topilmadi.");
      if (msg.includes("unique")) throw new AppError("BAD_INPUT", "Bu nomli xizmat allaqachon bor.");
      throw err;
    }
  }

  /** Xizmatni ro'yxatdan olish (eski yozilishlarga ta'sir qilmaydi). */
  async removeService(telegramId: number, serviceId: number): Promise<void> {
    const user = await this.actor(this.db, telegramId);
    this.requireRole(user, ["admin"]);
    const { rows } = await this.db.query(`UPDATE services SET active = false WHERE id = $1 AND active RETURNING id`, [
      serviceId,
    ]);
    if (!rows[0]) throw new AppError("NOT_FOUND", "Xizmat topilmadi.");
  }

  // =====================================================================
  // SHIFOKOR RASMI
  // =====================================================================

  /**
   * Rasmni almashtirish. doctorId berilmasa: o'z profili (ariza kutayotgan bo'lsa ham).
   * Boshqa shifokorning rasmini faqat admin almashtiradi.
   */
  async setDoctorPhoto(telegramId: number, dataUrl: string, doctorId?: number): Promise<Doctor | null> {
    const photo = parsePhoto(dataUrl);
    const user = await this.actor(this.db, telegramId);
    let id: number;
    if (doctorId === undefined) {
      const { rows } = await this.db.query(`SELECT id FROM doctors WHERE user_id = $1 AND active`, [user.id]);
      if (!rows[0]) throw new AppError("FORBIDDEN", "Avval shifokor sifatida ariza bering.");
      id = rows[0].id;
    } else {
      this.requireRole(user, ["admin"]);
      id = doctorId;
    }
    const { rows } = await this.db.query(
      `UPDATE doctors SET photo = $2, photo_at = now() WHERE id = $1 AND active RETURNING approved`,
      [id, photo],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    return rows[0].approved ? this.loadDoctor(this.db, id, this.today()) : null;
  }

  /** Rasm baytlari (sahifadagi <img> uchun). Ro'yxatdan olingan shifokorniki ko'rsatilmaydi. */
  async doctorPhoto(doctorId: number): Promise<Buffer | null> {
    const { rows } = await this.db.query(`SELECT photo FROM doctors WHERE id = $1 AND active`, [doctorId]);
    return rows[0]?.photo ? Buffer.from(rows[0].photo) : null;
  }

  // =====================================================================
  // BAHO (YULDUZ)
  // Faqat haqiqiy qabuldan keyin: navbat shu bemorniki va "done" bo'lishi kerak.
  // Bitta bemor bitta shifokorga bitta baho: qayta baholasa, eskisi almashadi.
  // =====================================================================

  /** Qabuldan keyin necha kun ichida baho berish mumkin. */
  static readonly RATE_DAYS = 7;

  async rateVisit(telegramId: number, ticketId: number, stars: number): Promise<{ doctorName: string; stars: number }> {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new AppError("BAD_INPUT", "1 dan 5 gacha yulduz tanlang.");
    const user = await this.actor(this.db, telegramId);
    const { rows } = await this.db.query(
      `SELECT t.id, t.doctor_id, t.status, t.finished_at, d.full_name, d.user_id AS doctor_user_id
         FROM tickets t JOIN doctors d ON d.id = t.doctor_id
        WHERE t.id = $1 AND t.user_id = $2`,
      [ticketId, user.id],
    );
    const t = rows[0];
    if (!t) throw new AppError("NOT_FOUND", "Navbat topilmadi.");
    if (t.status !== "done") throw new AppError("BAD_INPUT", "Baho faqat qabuldan keyin beriladi.");
    if (t.doctor_user_id === user.id) throw new AppError("FORBIDDEN", "O\u2018zingizga baho bera olmaysiz.");
    const ageDays = (this.now().getTime() - new Date(t.finished_at).getTime()) / 86_400_000;
    if (ageDays > QueueService.RATE_DAYS) throw new AppError("BAD_INPUT", "Bu qabulga baho berish muddati o\u2018tgan.");

    await this.db.query(
      `INSERT INTO ratings (doctor_id, user_id, ticket_id, stars, updated_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (doctor_id, user_id) DO UPDATE
         SET ticket_id = EXCLUDED.ticket_id, stars = EXCLUDED.stars, updated_at = EXCLUDED.updated_at`,
      [t.doctor_id, user.id, t.id, stars, this.now()],
    );
    return { doctorName: t.full_name, stars };
  }

  /** Bemor hali baholamagan oxirgi qabullar (har shifokordan bittasi, oxirgi 2 kun). */
  async pendingRatings(telegramId: number): Promise<PendingRating[]> {
    const user = await this.getUser(telegramId);
    if (!user) return [];
    const { rows } = await this.db.query(
      `SELECT DISTINCT ON (t.doctor_id) t.id, t.doctor_id, d.full_name, dep.name AS department_name,
              floor(extract(epoch FROM d.photo_at))::int AS photo_v
         FROM tickets t
         JOIN doctors d ON d.id = t.doctor_id
         JOIN departments dep ON dep.id = d.department_id
        WHERE t.user_id = $1 AND t.status = 'done' AND t.finished_at > $2
          AND d.active AND (d.user_id IS NULL OR d.user_id <> $1)
          AND NOT EXISTS (SELECT 1 FROM ratings r
                           WHERE r.doctor_id = t.doctor_id AND r.user_id = $1 AND r.ticket_id >= t.id)
        ORDER BY t.doctor_id, t.finished_at DESC`,
      [user.id, new Date(this.now().getTime() - 2 * 86_400_000)],
    );
    return rows.map((r) => ({
      ticketId: r.id,
      doctorId: r.doctor_id,
      doctorName: r.full_name,
      departmentName: r.department_name,
      photoUrl: photoUrl(r.doctor_id, r.photo_v),
    }));
  }

  // =====================================================================
  // ICHKI YORDAMCHILAR
  // =====================================================================

  /** "12", "12-xona", " 12 " -> "12" */
  private cleanRoom(input: string): string {
    const room = String(input ?? "").trim().replace(/-?\s*xona$/i, "").trim();
    if (!room || room.length > 10) throw new AppError("BAD_INPUT", "Xona raqamini yozing. Masalan: 12");
    return room;
  }

  private async loadRequest(sql: Sql, doctorId: number): Promise<DoctorRequest> {
    const { rows } = await sql.query(
      `SELECT d.id, d.full_name, d.department_id, dep.name AS department_name, d.room,
              u.phone, u.telegram_id, floor(extract(epoch FROM d.photo_at))::int AS photo_v
         FROM doctors d
         JOIN departments dep ON dep.id = d.department_id
         JOIN users u ON u.id = d.user_id
        WHERE d.id = $1`,
      [doctorId],
    );
    const r = rows[0];
    if (!r) throw new AppError("NOT_FOUND", "Ariza topilmadi.");
    return {
      id: r.id,
      fullName: r.full_name,
      phone: r.phone ?? null,
      telegramId: Number(r.telegram_id),
      departmentId: r.department_id,
      departmentName: r.department_name,
      room: r.room,
      photoUrl: photoUrl(r.id, r.photo_v),
    };
  }

  private async lockPendingRequest(tx: Sql, doctorId: number): Promise<DoctorRequest> {
    const { rows } = await tx.query(
      `SELECT id FROM doctors WHERE id = $1 AND active AND NOT approved AND user_id IS NOT NULL FOR UPDATE`,
      [doctorId],
    );
    if (!rows[0]) throw new AppError("NOTHING_TO_DO", "Bu ariza allaqachon ko\u2018rib chiqilgan.");
    return this.loadRequest(tx, doctorId);
  }

  private isEnvAdmin(telegramId: number): boolean {
    return this.adminTelegramId !== null && telegramId === this.adminTelegramId;
  }

  private toUser(r: any): User {
    const telegramId = Number(r.telegram_id);
    return {
      id: r.id,
      telegramId,
      fullName: r.full_name,
      phone: r.phone ?? null,
      role: this.isEnvAdmin(telegramId) ? "admin" : r.role,
    };
  }

  private async actor(sql: Sql, telegramId: number): Promise<User> {
    const { rows } = await sql.query(`SELECT * FROM users WHERE telegram_id = $1`, [telegramId]);
    if (!rows[0]) throw new AppError("NOT_REGISTERED", "Avval ism va telefoningizni kiriting.");
    return this.toUser(rows[0]);
  }

  private requireRole(user: User, roles: Role[]): void {
    if (!roles.includes(user.role)) throw new AppError("FORBIDDEN", "Bu amal uchun ruxsatingiz yo\u2018q.");
  }

  private async ownDoctorId(sql: Sql, user: User): Promise<number> {
    const { rows } = await sql.query(`SELECT id FROM doctors WHERE user_id = $1 AND active AND approved`, [
      user.id,
    ]);
    if (!rows[0]) {
      throw new AppError("FORBIDDEN", "Sizga shifokor profili biriktirilmagan. Adminga murojaat qiling.");
    }
    return rows[0].id;
  }

  private async loadDoctor(sql: Sql, doctorId: number, day: string): Promise<Doctor> {
    const { rows } = await sql.query(`${DOCTOR_SELECT} AND d.id = $2`, [day, doctorId]);
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    const avail = await this.availability(sql, rows);
    return toDoctor(rows[0], this.now(), avail.get(doctorId)!);
  }

  private async loadTicketView(sql: Sql, ticketId: number): Promise<TicketView> {
    const { rows } = await sql.query(`${TICKET_VIEW_SELECT} WHERE t.id = $1`, [ticketId]);
    return (await this.withPlan(sql, [toTicketView(rows[0])]))[0];
  }

  /** Bugun bo'lsa hozirgi daqiqa (o'tgan vaqtga yozilmaydi), boshqa kun 0. */
  private fromMinute(day: string): number {
    return day === this.today() ? tashkentClock(this.now()).minutes : 0;
  }

  private async dayRows(sql: Sql, doctorId: number, day: string): Promise<DayRow[]> {
    const { rows } = await sql.query(`SELECT ${DAY_ROW_COLUMNS} FROM tickets WHERE doctor_id = $1 AND day = $2`, [
      doctorId,
      day,
    ]);
    return rows as DayRow[];
  }

  /** Shifokorning shu kundagi band vaqtlari (bugun: hozirgi holat va surilishlar bilan). */
  private async busyOn(sql: Sql, doctor: any, day: string): Promise<[number, number][]> {
    const rows = await this.dayRows(sql, doctor.id, day);
    return day === this.today() ? todayPlan(scheduleOf(doctor), rows, this.now(), doctor.on_break).busy : plainBusy(rows);
  }

  /**
   * Har shifokorning eng yaqin bo'sh vaqti (yo'nalishdagi eng qisqa xizmat uchun) va
   * bugun bo'sh vaqt qolgan-qolmagani. Ro'yxat uchun hamma shifokorni birdaniga hisoblaydi.
   */
  private async availability(sql: Sql, doctors: any[]): Promise<Map<number, Availability>> {
    const result = new Map<number, Availability>();
    if (doctors.length === 0) return result;
    const today = this.today();
    const ids = doctors.map((d) => d.id);
    const { rows: tickets } = await sql.query(
      `SELECT doctor_id, day::text AS day_text, ${DAY_ROW_COLUMNS} FROM tickets
        WHERE doctor_id = ANY($1::int[]) AND day BETWEEN $2 AND $3`,
      [ids, today, addDays(today, BOOK_DAYS - 1)],
    );
    const { rows: shortest } = await sql.query(
      `SELECT department_id, min(minutes)::int AS m FROM services WHERE active GROUP BY department_id`,
    );
    const minOf = new Map(shortest.map((r) => [r.department_id, r.m as number]));

    for (const d of doctors) {
      const s = scheduleOf(d);
      const minutes = minOf.get(d.department_id) ?? FALLBACK_MINUTES;
      let nextFree: Availability["nextFree"] = null;
      let full = true;
      for (let i = 0; i < BOOK_DAYS && d.user_id != null; i++) {
        const day = addDays(today, i);
        if (!isWorkDay(s, day) || (i === 0 && (!d.accepting || d.on_break))) continue;
        const rows = tickets.filter((t) => t.doctor_id === d.id && t.day_text === day) as DayRow[];
        const busy = i === 0 ? todayPlan(s, rows, this.now(), d.on_break).busy : plainBusy(rows);
        const slots = freeSlots(s, busy, minutes, this.fromMinute(day));
        if (slots.length === 0) continue;
        if (i === 0) full = false;
        nextFree = { day, label: dayLabel(day, today), time: formatTime(slots[0]) };
        break;
      }
      result.set(d.id, { nextFree, full });
    }
    return result;
  }

  // Bir vaqtda kelgan so'rovlar bir-biriga xalaqit bermasligi uchun avval shifokor
  // qatori qulflanadi (FOR UPDATE). Shu shifokorning navbatiga tegadigan hamma amallar
  // shu tartibda ishlaydi: avval shifokor, keyin navbat.

  private async lockOwnDoctor(tx: Sql, telegramId: number): Promise<any> {
    const user = await this.actor(tx, telegramId);
    this.requireRole(user, DOCTOR_ROLES);
    const { rows } = await tx.query(
      `SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE user_id = $1 AND active AND approved FOR UPDATE`,
      [user.id],
    );
    if (!rows[0]) {
      throw new AppError("FORBIDDEN", "Sizga shifokor profili biriktirilmagan. Adminga murojaat qiling.");
    }
    return rows[0];
  }

  private async lockDoctorOfTicket(tx: Sql, ticketId: number): Promise<any> {
    const { rows } = await tx.query(
      `SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d JOIN tickets t ON t.doctor_id = d.id WHERE t.id = $1 FOR UPDATE OF d`,
      [ticketId],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Navbat topilmadi.");
    return rows[0];
  }

  private async lockTicket(tx: Sql, ticketId: number): Promise<any> {
    const { rows } = await tx.query(
      `SELECT t.*, t.day::text AS day_text, u.telegram_id
         FROM tickets t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.id = $1 FOR UPDATE OF t`,
      [ticketId],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Navbat topilmadi.");
    return rows[0];
  }

  /**
   * Vaqtga yozish: hamma tekshiruvlar, bo'sh vaqtni tanlash va raqam shu yerda.
   * Qaysi xizmat tanlangani saqlanmaydi: faqat qancha davom etishi (minutes).
   */
  private async createTicket(
    tx: Sql,
    doctorId: number,
    p: BookingChoice & { userId: number | null; name: string; phone: string | null; createdBy: number; selfService: boolean },
  ): Promise<number> {
    const today = this.today();
    const day = p.day ?? today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today || day > addDays(today, BOOK_DAYS - 1)) {
      throw new AppError("BAD_INPUT", `Faqat ${BOOK_DAYS} kun oldinga yozilsa bo\u2018ladi.`);
    }
    const { rows } = await tx.query(`SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE id = $1 AND active AND approved FOR UPDATE`, [doctorId]);
    const doctor = rows[0];
    if (!doctor) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    if (doctor.user_id == null) {
      // Telegrami ulanmagan shifokorda "Keyingisi"ni bosadigan odam yo'q: navbat yurmaydi
      throw new AppError("DOCTOR_NOT_LINKED", "Bu shifokor hali onlayn navbat bermaydi. Tez orada ulanadi.");
    }
    const s = scheduleOf(doctor);
    if (!isWorkDay(s, day)) {
      throw new AppError("DOCTOR_CLOSED", day === today ? "Bugun shifokorning dam olish kuni." : "Bu kun shifokorning dam olish kuni.");
    }
    if (day === today) {
      if (dayState(s, tashkentClock(this.now())) === "after") {
        throw new AppError("DOCTOR_CLOSED", `Bugungi qabul tugadi (${formatTime(s.workEnd)} gacha). Boshqa kunga yoziling.`);
      }
      if (!doctor.accepting) throw new AppError("DOCTOR_NOT_ACCEPTING", "Bu shifokorda bugun qabul yo\u2018q.");
      if (doctor.on_break) {
        throw new AppError("DOCTOR_ON_BREAK", "Shifokor tanaffusda. Yangi navbat birozdan keyin ochiladi.");
      }
    }

    // Qabul qancha davom etadi: tanlangan xizmatdan (bo'lmasa, yo'nalishning birinchi xizmati)
    const svc = await tx.query(
      `SELECT minutes FROM services WHERE department_id = $1 AND active AND ($2::int IS NULL OR id = $2)
        ORDER BY sort, id LIMIT 1`,
      [doctor.department_id, p.serviceId ?? null],
    );
    if (p.serviceId != null && !svc.rows[0]) throw new AppError("NOT_FOUND", "Xizmat topilmadi. Qaytadan tanlang.");
    const minutes: number = svc.rows[0]?.minutes ?? FALLBACK_MINUTES;

    if (p.userId !== null) {
      const existing = await tx.query(
        `SELECT day::text AS day, start_min FROM tickets
          WHERE doctor_id = $1 AND day >= $2 AND user_id = $3 AND status IN ('waiting', 'called')`,
        [doctorId, today, p.userId],
      );
      if (existing.rows[0]) {
        const e = existing.rows[0];
        throw new AppError(
          "ALREADY_IN_QUEUE",
          `Sizda bu shifokorga yozilish bor: ${dayLabel(e.day, today).toLowerCase()}, ${formatTime(e.start_min)}.`,
        );
      }
      const active = await tx.query(
        `SELECT count(*)::int AS n FROM tickets WHERE user_id = $1 AND day >= $2 AND status IN ('waiting', 'called')`,
        [p.userId, today],
      );
      if (p.selfService && active.rows[0].n >= MAX_ACTIVE) {
        throw new AppError("BAD_INPUT", `Bir vaqtda ${MAX_ACTIVE} tadan ko\u2018p yozilib bo\u2018lmaydi.`);
      }
    }

    // Vaqt: tanlangan bo'sh vaqt yoki eng yaqini
    const busy = await this.busyOn(tx, doctor, day);
    const slots = freeSlots(s, busy, minutes, this.fromMinute(day));
    let start: number;
    if (p.time) {
      const wanted = parseTime(p.time);
      if (wanted === null || !slots.includes(wanted)) {
        throw new AppError("SLOT_TAKEN", "Bu vaqt band bo\u2018lib qoldi. Boshqa vaqtni tanlang.");
      }
      start = wanted;
    } else if (slots.length > 0) {
      start = slots[0];
    } else if (!p.selfService) {
      // Registratura: bo'sh vaqt qolmagan bo'lsa ham oxiriga yozadi (odam oldida turibdi)
      start = Math.max(this.fromMinute(day), s.workStart, ...busy.map(([, end]) => end));
    } else {
      throw new AppError("DAY_FULL", "Bu kunga bo\u2018sh vaqt qolmadi. Boshqa kunni tanlang.");
    }

    // Raqam: shu shifokorda shu kun oxirgi raqam + 1 (birinchisi 1).
    const counter = await tx.query(
      `INSERT INTO daily_counters (doctor_id, day, last_number) VALUES ($1, $2, 1)
       ON CONFLICT (doctor_id, day) DO UPDATE SET last_number = daily_counters.last_number + 1
       RETURNING last_number`,
      [doctorId, day],
    );
    const number: number = counter.rows[0].last_number;

    // Yaqin vaqtga yozilgan bo'lsa, eslatma kerak emas: bemor hozirgina ko'rdi
    const soon = day === today && start - this.fromMinute(day) <= REMIND_BEFORE + 30;
    const ins = await tx.query(
      `INSERT INTO tickets (doctor_id, day, number, user_id, patient_name, patient_phone, created_by,
                            notified_3, start_min, minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [doctorId, day, number, p.userId, p.name, p.phone, p.createdBy, soon, start, minutes],
    );
    return ins.rows[0].id;
  }

  /** Navbatdagi birinchi bemorni (vaqti eng erta) xonaga chaqiradi. */
  private async callFirstWaiting(
    tx: Sql,
    doctor: any,
    day: string,
    notices: Notice[],
  ): Promise<{ current: Ticket | null; notices: Notice[] }> {
    const { rows } = await tx.query(
      `UPDATE tickets t SET status = 'called', called_at = $3, prev_start_min = NULL
         FROM (SELECT id FROM tickets
                WHERE doctor_id = $1 AND day = $2 AND status = 'waiting'
                ORDER BY start_min, number LIMIT 1) n
        WHERE t.id = n.id
        RETURNING t.*, t.day::text AS day_text, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
      [doctor.id, day, this.now()],
    );
    const called = rows[0];
    if (called && called.telegram_id != null) notices.push(this.notice(called, doctor, "your_turn", 0));
    notices.push(...(await this.replan(tx, doctor, day)));
    return { current: called ? toTicket(called) : null, notices };
  }

  /**
   * Bugungi jadvalni hozirgi holatga moslaydi va kerakli xabarlarni tayyorlaydi:
   *  - earlier: oldingilar tez tugadi, navbatingiz ertaroq keldi (1 soatdan ko'p oldin)
   *  - later:   shifokor cho'zildi, vaqtingiz surildi, zalda behuda kutmang
   *  - remind:  1,5 soat qoldi: 30 daqiqa oldin klinikada bo'ling
   *  - ready:   siz keyingisiz, eshik oldida bo'ling
   * Shifokor qatori qulflangan bo'lishi kerak.
   */
  private async replan(tx: Sql, doctor: any, day: string): Promise<Notice[]> {
    if (day !== this.today()) return [];
    const rows = await this.dayRows(tx, doctor.id, day);
    const { nowMin, waiting, plan } = todayPlan(scheduleOf(doctor), rows, this.now(), doctor.on_break);
    if (waiting.length === 0) return [];
    const { rows: people } = await tx.query(
      `SELECT t.id, t.notified_1, t.notified_3, t.number, t.prev_start_min, u.telegram_id
         FROM tickets t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.id = ANY($1::int[])`,
      [waiting.map((w) => w.id)],
    );
    const byId = new Map(people.map((r) => [r.id, r]));

    const notices: Notice[] = [];
    for (const [i, item] of plan.entries()) {
      const r = byId.get(item.id);
      const say = (kind: NoticeKind, extra: Partial<Notice> = {}) => {
        if (r.telegram_id != null) notices.push({ ...this.notice({ ...r, start_min: item.start }, doctor, kind, i), ...extra });
      };
      let remindSent = r.notified_3;
      if (item.change?.kind === "earlier") {
        const old = r.prev_start_min ?? item.change.from;
        await tx.query(`UPDATE tickets SET start_min = $2, prev_start_min = $3, notified_3 = true WHERE id = $1`, [
          item.id,
          item.start,
          old,
        ]);
        say("earlier", { oldStartAt: formatTime(old) });
        remindSent = true;
      } else if (item.change?.kind === "later") {
        await tx.query(`UPDATE tickets SET start_min = $2, prev_start_min = NULL WHERE id = $1`, [item.id, item.start]);
        say("later", { oldStartAt: formatTime(item.change.from) });
      }
      if (!remindSent && item.start - nowMin <= REMIND_BEFORE) {
        await tx.query(`UPDATE tickets SET notified_3 = true WHERE id = $1`, [item.id]);
        say("remind");
      }
      if (i === 0 && !r.notified_1 && item.est - nowMin <= 15) {
        await tx.query(`UPDATE tickets SET notified_1 = true, notified_3 = true WHERE id = $1`, [item.id]);
        say("ready");
      }
    }
    return notices;
  }

  /** Shifokorning ish vaqti ustunlari (rasm baytlarisiz). */
  private async doctorRow(sql: Sql, doctorId: number): Promise<any> {
    const { rows } = await sql.query(`SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE id = $1`, [doctorId]);
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    return rows[0];
  }

  /** Navbatlarga kun nomini va (bugun bo'lsa) taxminiy kirish vaqtini qo'shadi. */
  private async withPlan(sql: Sql, views: TicketView[]): Promise<TicketView[]> {
    const today = this.today();
    const cache = new Map<number, PlanItem[]>();
    for (const v of views) {
      v.dayLabel = dayLabel(v.day, today);
      if (v.status !== "waiting" || v.day !== today) continue;
      let plan = cache.get(v.doctorId);
      if (!plan) {
        const doctor = await this.doctorRow(sql, v.doctorId);
        plan = todayPlan(scheduleOf(doctor), await this.dayRows(sql, v.doctorId, today), this.now(), doctor.on_break).plan;
        cache.set(v.doctorId, plan);
      }
      const p = plan.find((x) => x.id === v.id);
      if (p) v.etaAt = formatTime(p.est);
    }
    return views;
  }

  private notice(ticketRow: any, doctor: any, kind: NoticeKind, ahead: number): Notice {
    const n: Notice = {
      telegramId: Number(ticketRow.telegram_id),
      kind,
      ticketId: ticketRow.id,
      number: ticketRow.number,
      room: doctor.room,
      doctorName: doctor.full_name,
      ahead,
    };
    if (ticketRow.start_min != null) {
      n.startAt = formatTime(ticketRow.start_min);
      n.arriveBy = formatTime(Math.max(0, ticketRow.start_min - ARRIVE_EARLY));
    }
    return n;
  }

  /** "Yozildingiz" xabari (bemor o'zi yozilganda, chatda ham qolsin). */
  bookedNotice(telegramId: number, t: TicketView): Notice {
    return {
      telegramId,
      kind: "booked",
      ticketId: t.id,
      number: t.number,
      room: t.room,
      doctorName: t.doctorName,
      ahead: t.ahead,
      startAt: t.startAt,
      arriveBy: t.arriveBy,
      dayLabel: t.dayLabel,
    };
  }
}
