import { createCipheriv, createDecipheriv, createHash, pbkdf2, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Kriptografik rastgele jeton (hex). 32 bayt → 64 karakter. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

/** Eşit dağılımlı 6 haneli kod (000000-999999). */
export function randomCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Karşılaştırma süresi, eşleşen karakter sayısını ele vermesin. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---- E-posta / şifre sıfırlama kodları ----
// Kod kısa ömürlü ve deneme sayısı sınırlı olduğu için şifrelerdeki kadar yüksek tekrar sayısı gerekmez.
const CODE_ITERATIONS = 100_000;

export async function hashCode(code: string, salt: Buffer): Promise<Buffer> {
  return pbkdf2Async(code, salt, CODE_ITERATIONS, 32, 'sha256');
}

export async function verifyCode(code: string, salt: Buffer, expected: Buffer): Promise<boolean> {
  const actual = await hashCode(code, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function newSalt(): Buffer {
  return randomBytes(16);
}

// ---- Şifreli + imzalı çerez değerleri (Google girişinin geçici durumu) ----

/**
 * JSON değeri AES-256-GCM ile şifreler: kullanıcı içeriği ne okuyabilir ne değiştirebilir. purpose, bir çerezin
 * değerinin başka bir çerez yerine kullanılmasını engeller.
 */
export function seal(value: unknown, secret: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function unseal<T>(sealed: string | undefined, secret: string, purpose: string): T | null {
  if (!sealed) return null;
  try {
    const data = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret, purpose), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    const text = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    return JSON.parse(text) as T;
  } catch {
    return null; // bozuk, değiştirilmiş veya başka anahtarla şifrelenmiş
  }
}

function deriveKey(secret: string, purpose: string): Buffer {
  return createHash('sha256').update(`${purpose}\0${secret}`).digest();
}
