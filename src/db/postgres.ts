// Haqiqiy PostgreSQL bilan ulanish (serverga qo'yilganda ishlatiladi).
import pg from "pg";
import type { Db, Sql } from "./db.js";

export function createPostgresDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });

  // pg kutubxonasi natijani o'z turi bilan qaytaradi, biz uni umumiy { rows } ko'rinishiga keltiramiz.
  const run = (client: pg.Pool | pg.PoolClient) => async (text: string, params?: unknown[]) => {
    const result = await client.query(text, params as unknown[]);
    return { rows: result.rows as any[] };
  };

  return {
    query: run(pool),

    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: Sql = { query: run(client) };
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },

    async exec(sql) {
      await pool.query(sql);
    },

    close: () => pool.end(),
  };
}
