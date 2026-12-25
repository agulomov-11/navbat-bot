// PGlite: kompyuterda serversiz ishlaydigan haqiqiy Postgres.
// - testlarda xotirada (dataDir berilmaydi), har test toza bazadan boshlanadi;
// - kompyuterda ishlatganda "data/pgdata" papkasida saqlanadi.
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "./db.js";

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const pg = new PGlite(dataDir);
  await pg.waitReady;

  return {
    query: (text, params) => pg.query(text, params as any[]),
    transaction: (fn) => pg.transaction((tx) => fn({ query: (text, params) => tx.query(text, params as any[]) })),
    async exec(sql) {
      await pg.exec(sql);
    },
    close: () => pg.close(),
  };
}

/** Testlar uchun qisqa nom. */
export const createMemoryDb = () => createPgliteDb();
