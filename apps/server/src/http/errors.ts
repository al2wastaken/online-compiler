/**
 * Kullanıcıya gösterilecek hata. Route'lar bunu fırlatır; hata işleyici { error, code } JSON'u olarak döndürür.
 * Mesajlar Türkçedir ve iç ayrıntı içermez.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code?: string) => new HttpError(400, message, code);
export const unauthorized = (message = 'Bu işlem için giriş yapmalısınız.') => new HttpError(401, message, 'login_required');
export const forbidden = (message: string, code?: string) => new HttpError(403, message, code);
export const notFound = (message = 'Bulunamadı.') => new HttpError(404, message, 'not_found');
export const conflict = (message: string, code?: string) => new HttpError(409, message, code);
export const tooMany = (message: string, code = 'rate_limited') => new HttpError(429, message, code);
export const unavailable = (message: string) => new HttpError(503, message, 'unavailable');

/** Postgres benzersizlik ihlali (23505). */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint?: string };
  return e?.code === '23505' && (!constraint || e.constraint === constraint);
}
