// Foydalanuvchiga ko'rsatiladigan xatolar. Matn o'zbekcha, kod esa dastur uchun.

export type ErrorCode =
  | "NOT_REGISTERED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_INPUT"
  | "ALREADY_IN_QUEUE"
  | "DOCTOR_ON_BREAK"
  | "DOCTOR_NOT_ACCEPTING"
  | "DOCTOR_NOT_LINKED" // shifokorning Telegrami hali ulanmagan
  | "DOCTOR_CLOSED" // dam olish kuni yoki bugungi ish tugagan
  | "DAY_FULL" // bu kunga boshqa bemor sig'maydi
  | "SLOT_TAKEN" // tanlangan vaqtni boshqa odam olib qo'ydi
  | "NOTHING_TO_DO";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
