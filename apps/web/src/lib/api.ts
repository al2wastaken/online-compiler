/**
 * Sunucu API'si için küçük istemci. Durum değiştiren her istek JSON gövdesi ve "X-OC-Request: 1" başlığıyla gider
 * (sunucudaki CSRF kontrolü). Hata cevapları { error, code } biçimindedir; ApiError olarak fırlatılır.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** E-postası doğrulanmamış kullanıcı korumalı bir uç noktaya gelince çağrılır (doğrulama sayfasına yönlendirmek için). */
let onUnverified: (() => void) | null = null;
export function setUnverifiedHandler(handler: () => void): void {
  onUnverified = handler;
}

/** keepalive: sayfa kapanırken gönderilen istek yarıda kalmasın (tarayıcı sınırı ~64 KB). */
async function request<T>(method: string, url: string, body?: unknown, keepalive = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-OC-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive,
    });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.', 0, 'network');
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null; // JSON olmayan cevap (ör. vekil sunucunun hata sayfası)
  }
  if (!response.ok) {
    const { error, code } = (data ?? {}) as { error?: string; code?: string };
    if (response.status === 403 && code === 'email_unverified') onUnverified?.();
    throw new ApiError(error ?? `Sunucu hatası (${response.status}).`, response.status, code);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T = { ok: true }>(url: string, body: unknown = {}, keepalive = false) => request<T>('POST', url, body, keepalive),
  put: <T = { ok: true }>(url: string, body: unknown, keepalive = false) => request<T>('PUT', url, body, keepalive),
  delete: <T = { ok: true }>(url: string) => request<T>('DELETE', url),
};

/** Hatayı kullanıcıya gösterilecek metne çevirir. */
export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Beklenmeyen bir hata oluştu.';
}
