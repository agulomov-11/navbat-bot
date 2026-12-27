// NAVBAT MANTIQI: botning yuragi.
// Bot ham, mini app ham faqat shu klassni chaqiradi. Har amalda kim so'rayotgani
// (telegramId) va uning roli SHU YERDA tekshiriladi, shuning uchun ekrandagi tugmani
// yashirish yetarli emas degan muammo bo'lmaydi.

import type { Db, Sql } from "../db/db.js";
import { AppError } from "./errors.js";
import type {
  Department,
  Doctor,
  DoctorQueue,
  DoctorRequest,
  Notice,
  NoticeKind,
  PendingRating,
  Role,
  Ticket,
  TicketView,
  User,
} from "./types.js";
import { ROLES } from "./types.js";
import { parsePhoto } from "./photo.js";
import {
  dayState,
  estimateStarts,
  formatDays,
  formatTime,
  parseTime,
  tashkentClock,
  type WorkSchedule,
} from "./schedule.js";
import { cleanName, normalizePhone, tashkentDay } from "./util.js";

export interface QueueOptions {
  /** .env dagi ADMIN_ID: shu odam doim admin bo'ladi. */
  adminTelegramId?: number | null;
  /** Testlarda vaqtni boshqarish uchun. */
  now?: () => Date;
}

const STAFF: Role[] = ["registratura", "admin"];
/** Navbatiga taxminan shuncha daqiqa qolganda bot "yetib keling" deydi. */
const COME_BEFORE_MINUTES = 30;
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
  };
}

/**
 * Shifokorning bugungi vaqt hisobi: ish holati, o'rtacha qabul vaqti va
 * navbatdagilar (hamda hozir navbat olsa yangi bemor) taxminan soat nechada kirishi.
 */
function timing(r: any, now: Date) {
  const schedule: WorkSchedule = {
    workStart: r.work_start,
    workEnd: r.work_end,
    lunchStart: r.lunch_start,
    lunchEnd: r.lunch_end,
    workDays: r.work_days,
    visitMinutes: r.visit_minutes,
  };
  const clock = tashkentClock(now);
  const state = dayState(schedule, clock);
  const avg: number = r.learned_minutes ?? r.visit_minutes;
  const inRoomFor = r.current_called_at ? Math.max(0, (now.getTime() - new Date(r.current_called_at).getTime()) / 60_000) : null;
  /** n-o'rindagi (0 = navbatda birinchi) bemor taxminan qachon kiradi (kun boshidan daqiqa). */
  const startAt = (position: number) => estimateStarts(schedule, clock.minutes, inRoomFor, avg, position + 1)[position];
  const newcomerAt = startAt(r.waiting ?? 0);
  const closed = state === "dayoff" || state === "after";
  // Kun to'ldi: yangi bemorning qabuli ish tugashigacha ulgurmaydi
  const full = closed || newcomerAt + avg > schedule.workEnd;
  return { schedule, clock, state, avg, startAt, closed, full, newcomerAt };
}

function toDoctor(r: any, now: Date): Doctor {
  const t = timing(r, now);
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
      visitMinutes: r.visit_minutes,
    },
    avgMinutes: Math.round(t.avg),
    dayState: t.state,
    nextAt: t.full ? null : formatTime(t.newcomerAt),
    full: t.full,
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
         (SELECT t.called_at FROM tickets t
           WHERE t.doctor_id = d.id AND t.day = $1 AND t.status = 'called') AS current_called_at,
         d.work_start, d.work_end, d.lunch_start, d.lunch_end, d.work_days, d.visit_minutes,
         -- Oxirgi 30 ta qabulning o'rtacha (mediana) davomiyligi. 5 tadan kam bo'lsa, jadvaldagi raqam.
         (SELECT CASE WHEN count(*) >= 5 THEN round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.m))::int END
            FROM (SELECT extract(epoch FROM t.finished_at - t.called_at) / 60 AS m FROM tickets t
                   WHERE t.doctor_id = d.id AND t.status = 'done' AND t.called_at IS NOT NULL
                     AND t.finished_at - t.called_at BETWEEN interval '2 minutes' AND interval '2 hours'
                   ORDER BY t.finished_at DESC LIMIT 30) x) AS learned_minutes,
         floor(extract(epoch FROM d.photo_at))::int AS photo_v,
         (SELECT count(*)::int FROM tickets t WHERE t.doctor_id = d.id AND t.status = 'done') AS served,
         (SELECT round(avg(r.stars), 1)::float8 FROM ratings r WHERE r.doctor_id = d.id) AS rating,
         (SELECT count(*)::int FROM ratings r WHERE r.doctor_id = d.id) AS rating_count
    FROM doctors d
    JOIN departments dep ON dep.id = d.department_id
   WHERE d.active AND d.approved`;

/** Navbat amallari uchun shifokor qatori (rasm baytlarisiz, ular katta). */
const DOCTOR_LOCK_COLUMNS = "d.id, d.full_name, d.department_id, d.room, d.user_id, d.accepting, d.on_break, d.active, d.approved";

const TICKET_VIEW_SELECT = `
  SELECT t.*, d.full_name AS doctor_name, d.room, d.on_break, dep.name AS department_name,
         (SELECT count(*)::int FROM tickets w
           WHERE w.doctor_id = t.doctor_id AND w.day = t.day
             AND w.status = 'waiting' AND w.number < t.number) AS ahead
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
    etaAt: null, // withEta() to'ldiradi
    etaMinutes: null,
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
    return rows.map((r) => toDoctor(r, this.now()));
  }

  async getDoctor(doctorId: number): Promise<Doctor> {
    return this.loadDoctor(this.db, doctorId, this.today());
  }

  // =====================================================================
  // BEMOR
  // =====================================================================

  /** Bemor o'zi navbat oladi. */
  async takeTicket(telegramId: number, doctorId: number): Promise<TicketView> {
    return this.db.transaction(async (tx) => {
      const user = await this.actor(tx, telegramId);
      const ticketId = await this.createTicket(tx, doctorId, {
        userId: user.id,
        name: user.fullName,
        phone: user.phone,
        createdBy: user.id,
        selfService: true,
      });
      return this.loadTicketView(tx, ticketId);
    });
  }

  /** Bemorning bugungi navbatlari (kutayotgan, xonadagi va "kelmadi" bo'lganlari). */
  async myTickets(telegramId: number): Promise<TicketView[]> {
    const user = await this.actor(this.db, telegramId);
    const { rows } = await this.db.query(
      `${TICKET_VIEW_SELECT}
       WHERE t.user_id = $1 AND t.day = $2 AND t.status IN ('waiting', 'called', 'no_show')
       ORDER BY t.created_at`,
      [user.id, this.today()],
    );
    return this.withEta(this.db, rows.map(toTicketView));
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

      await tx.query(`UPDATE tickets SET status = 'cancelled', finished_at = $2 WHERE id = $1`, [t.id, this.now()]);

      const notices: Notice[] = [];
      if (!own && t.telegram_id != null) {
        notices.push(this.notice(t, doctor, "cancelled", 0));
      }
      notices.push(...(await this.thresholdNotices(tx, doctor, this.today())));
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
    patient: { fullName: string; phone?: string | null },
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
      `SELECT * FROM tickets
        WHERE doctor_id = $1 AND day = $2 AND status IN ('waiting', 'called', 'no_show')
        ORDER BY number`,
      [id, day],
    );
    const tickets = rows.map(toTicket);
    return {
      doctor,
      current: tickets.find((t) => t.status === "called") ?? null,
      waiting: tickets.filter((t) => t.status === "waiting"),
      noShow: tickets.filter((t) => t.status === "no_show"),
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
      notices.push(...(await this.thresholdNotices(tx, doctor, day)));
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
          RETURNING t.*, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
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
         RETURNING t.*, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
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
          ORDER BY t.number`,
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
    input: { workStart: string; workEnd: string; lunchStart: string; lunchEnd: string; workDays: string; visitMinutes: number },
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
    const visitMinutes = Number(input.visitMinutes);
    if (!Number.isInteger(visitMinutes) || visitMinutes < 5 || visitMinutes > 120) {
      throw new AppError("BAD_INPUT", "Bitta bemorga 5 dan 120 daqiqagacha vaqt tanlang.");
    }

    const user = await this.actor(this.db, telegramId);
    let id = doctorId;
    if (id === undefined) {
      this.requireRole(user, DOCTOR_ROLES);
      id = await this.ownDoctorId(this.db, user);
    } else {
      this.requireRole(user, ["admin"]);
    }
    const { rows } = await this.db.query(
      `UPDATE doctors SET work_start = $2, work_end = $3, lunch_start = $4, lunch_end = $5, work_days = $6, visit_minutes = $7
        WHERE id = $1 AND active RETURNING id`,
      [id, workStart, workEnd, lunchStart, lunchEnd, workDays, visitMinutes],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    return this.loadDoctor(this.db, id, this.today());
  }

  /**
   * Har daqiqada chaqiriladi: vaqt o'tgani sari kimgadir "yetib keling" xabari kerak bo'lib qoladi
   * (masalan, oldingi bemor uzoq qolib, keyin tez chiqib ketganda). Xabar bir marta boradi.
   */
  async tick(): Promise<Notice[]> {
    const day = this.today();
    const { rows } = await this.db.query(
      `SELECT DISTINCT doctor_id FROM tickets WHERE day = $1 AND status = 'waiting' AND NOT notified_3`,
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
          return d[0] && !d[0].on_break ? this.thresholdNotices(tx, d[0], day) : [];
        })),
      );
    }
    return notices;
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
    return toDoctor(rows[0], this.now());
  }

  private async loadTicketView(sql: Sql, ticketId: number): Promise<TicketView> {
    const { rows } = await sql.query(`${TICKET_VIEW_SELECT} WHERE t.id = $1`, [ticketId]);
    return (await this.withEta(sql, [toTicketView(rows[0])]))[0];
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

  /** Yangi navbat raqami berish: hamma tekshiruvlar va raqam shu yerda. */
  private async createTicket(
    tx: Sql,
    doctorId: number,
    p: { userId: number | null; name: string; phone: string | null; createdBy: number; selfService: boolean },
  ): Promise<number> {
    const day = this.today();
    const { rows } = await tx.query(`SELECT ${DOCTOR_LOCK_COLUMNS} FROM doctors d WHERE id = $1 AND active AND approved FOR UPDATE`, [doctorId]);
    const doctor = rows[0];
    if (!doctor) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    if (doctor.user_id == null) {
      // Telegrami ulanmagan shifokorda "Keyingisi"ni bosadigan odam yo'q: navbat yurmaydi
      throw new AppError("DOCTOR_NOT_LINKED", "Bu shifokor hali onlayn navbat bermaydi. Tez orada ulanadi.");
    }
    const t = timing(await this.doctorRow(tx, doctorId, day), this.now());
    if (t.state === "dayoff") throw new AppError("DOCTOR_CLOSED", "Bugun shifokorning dam olish kuni.");
    if (t.state === "after") {
      throw new AppError("DOCTOR_CLOSED", `Bugungi qabul tugadi (${formatTime(t.schedule.workEnd)} gacha). Ertaga navbat oling.`);
    }
    if (p.selfService && t.full) {
      throw new AppError("DAY_FULL", "Bugungi ish vaqtiga navbat to\u2018ldi. Ertaga navbat oling.");
    }
    if (!doctor.accepting) throw new AppError("DOCTOR_NOT_ACCEPTING", "Bu shifokorda bugun qabul yo\u2018q.");
    if (doctor.on_break) {
      throw new AppError("DOCTOR_ON_BREAK", "Shifokor tanaffusda. Yangi navbat birozdan keyin ochiladi.");
    }

    if (p.userId !== null) {
      const existing = await tx.query(
        `SELECT number FROM tickets
          WHERE doctor_id = $1 AND day = $2 AND user_id = $3 AND status IN ('waiting', 'called')`,
        [doctorId, day, p.userId],
      );
      if (existing.rows[0]) {
        throw new AppError(
          "ALREADY_IN_QUEUE",
          `Sizda bu shifokorga navbat bor: ${existing.rows[0].number}-raqam.`,
        );
      }
    }

    // Raqam: shu shifokorda bugun oxirgi raqam + 1 (birinchisi 1).
    const counter = await tx.query(
      `INSERT INTO daily_counters (doctor_id, day, last_number) VALUES ($1, $2, 1)
       ON CONFLICT (doctor_id, day) DO UPDATE SET last_number = daily_counters.last_number + 1
       RETURNING last_number`,
      [doctorId, day],
    );
    const number: number = counter.rows[0].last_number;

    const aheadRes = await tx.query(
      `SELECT count(*)::int AS n FROM tickets WHERE doctor_id = $1 AND day = $2 AND status = 'waiting'`,
      [doctorId, day],
    );
    const ahead: number = aheadRes.rows[0].n;

    // Navbat olgan payt oldida kam odam bo'lsa (yoki 30 daqiqadan kam qolgan bo'lsa),
    // "yetib keling" xabarini qayta yubormaymiz: bemor buni ekranda ko'rib turibdi.
    const soon = t.startAt(ahead) - t.clock.minutes <= COME_BEFORE_MINUTES;
    const ins = await tx.query(
      `INSERT INTO tickets (doctor_id, day, number, user_id, patient_name, patient_phone, created_by,
                            notified_3, notified_1)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [doctorId, day, number, p.userId, p.name, p.phone, p.createdBy, ahead <= 3 || soon, ahead <= 1],
    );
    return ins.rows[0].id;
  }

  /** Navbatdagi birinchi bemorni xonaga chaqiradi. */
  private async callFirstWaiting(
    tx: Sql,
    doctor: any,
    day: string,
    notices: Notice[],
  ): Promise<{ current: Ticket | null; notices: Notice[] }> {
    const { rows } = await tx.query(
      `UPDATE tickets t SET status = 'called', called_at = $3
         FROM (SELECT id FROM tickets
                WHERE doctor_id = $1 AND day = $2 AND status = 'waiting'
                ORDER BY number LIMIT 1) n
        WHERE t.id = n.id
        RETURNING t.*, (SELECT telegram_id FROM users u WHERE u.id = t.user_id) AS telegram_id`,
      [doctor.id, day, this.now()],
    );
    const called = rows[0];
    if (called && called.telegram_id != null) notices.push(this.notice(called, doctor, "your_turn", 0));
    notices.push(...(await this.thresholdNotices(tx, doctor, day)));
    return { current: called ? toTicket(called) : null, notices };
  }

  /**
   * Navbat o'zgargandan keyin: kimning oldida 3 yoki 1 kishi qolgan bo'lsa, xabar tayyorlaydi.
   * Har bir xabar bir marta yuboriladi (notified_3 / notified_1).
   */
  private async thresholdNotices(tx: Sql, doctor: any, day: string): Promise<Notice[]> {
    const { rows } = await tx.query(
      `SELECT t.*, u.telegram_id FROM tickets t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.doctor_id = $1 AND t.day = $2 AND t.status = 'waiting'
        ORDER BY t.number LIMIT 20`,
      [doctor.id, day],
    );
    if (rows.length === 0) return [];
    const t = timing(await this.doctorRow(tx, doctor.id, day), this.now());
    const notices: Notice[] = [];
    for (const [ahead, r] of rows.entries()) {
      const etaMinutes = Math.max(0, Math.round(t.startAt(ahead) - t.clock.minutes));
      let kind: NoticeKind | null = null;
      if (ahead <= 1 && !r.notified_1) {
        kind = "ready";
        await tx.query(`UPDATE tickets SET notified_1 = true, notified_3 = true WHERE id = $1`, [r.id]);
      } else if ((ahead <= 3 || etaMinutes <= COME_BEFORE_MINUTES) && !r.notified_3) {
        // "Yetib keling": oldida 3 kishi qolganda YOKI taxminan 30 daqiqa qolganda (qaysi biri oldin bo'lsa)
        kind = "come";
        await tx.query(`UPDATE tickets SET notified_3 = true WHERE id = $1`, [r.id]);
      }
      if (kind && r.telegram_id != null) {
        notices.push({ ...this.notice(r, doctor, kind, ahead), etaMinutes, etaAt: formatTime(t.startAt(ahead)) });
      }
    }
    return notices;
  }

  /** Shifokorning to'liq qatori (vaqt hisobi uchun). */
  private async doctorRow(sql: Sql, doctorId: number, day: string): Promise<any> {
    const { rows } = await sql.query(`${DOCTOR_SELECT} AND d.id = $2`, [day, doctorId]);
    if (!rows[0]) throw new AppError("NOT_FOUND", "Shifokor topilmadi.");
    return rows[0];
  }

  /** Kutayotgan navbatlarga taxminiy kirish vaqtini qo'shadi. */
  private async withEta(sql: Sql, views: TicketView[]): Promise<TicketView[]> {
    const day = this.today();
    const cache = new Map<number, ReturnType<typeof timing>>();
    for (const v of views) {
      if (v.status !== "waiting") continue;
      let t = cache.get(v.doctorId);
      if (!t) {
        t = timing(await this.doctorRow(sql, v.doctorId, day), this.now());
        cache.set(v.doctorId, t);
      }
      const at = t.startAt(v.ahead);
      v.etaAt = formatTime(at);
      v.etaMinutes = Math.max(0, Math.round(at - t.clock.minutes));
    }
    return views;
  }

  private notice(ticketRow: any, doctor: any, kind: NoticeKind, ahead: number): Notice {
    return {
      telegramId: Number(ticketRow.telegram_id),
      kind,
      ticketId: ticketRow.id,
      number: ticketRow.number,
      room: doctor.room,
      doctorName: doctor.full_name,
      ahead,
    };
  }
}
