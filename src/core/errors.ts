// Foydalanuvchiga ko'rsatiladigan xatolar. Matn o'zbekcha, kod esa dastur uchun.

export type ErrorCode =
  | "NOT_REGISTERED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_INPUT"
  | "ALREADY_IN_QUEUE"
  | "DOCTOR_ON_BREAK"
  | "DOCTOR_NOT_ACCEPTING"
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
