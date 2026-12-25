// Baza bilan ishlash uchun kichik umumiy "ko'prik".
// Ishda haqiqiy PostgreSQL (pg), testlarda esa PGlite (xotiradagi Postgres) ishlatiladi.
// Navbat mantiqi faqat shu interfeysni biladi, shuning uchun ikkalasida ham bir xil ishlaydi.

export interface Sql {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface Db extends Sql {
  /** Bir nechta so'rovni bitta tranzaksiyada bajaradi: yo hammasi, yo hech biri. */
  transaction<R>(fn: (tx: Sql) => Promise<R>): Promise<R>;
  /** Bir nechta SQL buyruqni birga bajaradi (jadvallar yaratish uchun). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}
