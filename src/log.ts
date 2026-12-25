// console.log / warn / error yozuvlarini data/bot.log fayliga ham yozib boradi
// (bot oynasi yopiq bo'lsa ham nima bo'lganini ko'rish uchun).

import fs from "node:fs";
import path from "node:path";
import util from "node:util";

export function logToFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const level of ["log", "warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      const time = new Date().toLocaleString("uz-UZ", { timeZone: "Asia/Tashkent" });
      try {
        fs.appendFileSync(file, `[${time}] ${util.format(...args)}\n`);
      } catch {
        // log yozilmasa ham bot ishlayveradi
      }
    };
  }
}
