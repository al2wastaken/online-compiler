import { hash, verify } from '@node-rs/argon2';
import { pbkdf2, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

/**
 * Şifreler argon2id ile özetlenir (PHC biçimi: $argon2id$v=19$m=...). Parametreler OWASP önerisidir:
 * 19 MiB bellek, 2 tur, 1 iş parçacığı.
 *
 * Eski sistemden taşınan hesaplar "pbkdf2-sha256$<tur>$<salt b64>$<özet b64>" biçimindedir (PBKDF2-HMAC-SHA256,
 * 16 bayt salt, 32 bayt özet; eski PasswordHasher.cs ile aynı). Bu hesaplar ilk başarılı girişte argon2id'ye çevrilir.
 */
const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export interface PasswordCheck {
  valid: boolean;
  /** Doğru ama eski biçimde: yeni özetle yeniden yazılmalı. */
  needsRehash: boolean;
}

export async function verifyPassword(stored: string, password: string): Promise<PasswordCheck> {
  if (stored.startsWith('$argon2')) {
    try {
      return { valid: await verify(stored, password), needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
  if (stored.startsWith('pbkdf2-sha256$')) {
    const [, iterationsText, saltText, hashText] = stored.split('$');
    const iterations = Number(iterationsText);
    if (!Number.isInteger(iterations) || iterations < 1 || !saltText || !hashText) return { valid: false, needsRehash: false };
    const expected = Buffer.from(hashText, 'base64');
    const actual = await pbkdf2Async(password, Buffer.from(saltText, 'base64'), iterations, expected.length, 'sha256');
    const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
    return { valid, needsRehash: valid };
  }
  return { valid: false, needsRehash: false };
}

/** Eski SQL Server sütunlarından (SifreHash, SifreSalt, Iterasyon) taşıma biçimini üretir. */
export function legacyPasswordHash(hashBytes: Buffer, salt: Buffer, iterations: number): string {
  return `pbkdf2-sha256$${iterations}$${salt.toString('base64')}$${hashBytes.toString('base64')}`;
}

/**
 * Kullanıcı bulunamadığında da aynı sürede cevap vermek için (kullanıcı adı tahminini zorlaştırır) kullanılan sahte
 * özet. İlk çağrıda üretilir.
 */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('sahte-sifre-zamanlama-icin');
  await verifyPassword(await dummyHash, password);
}

export function passwordLengthError(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `Şifre ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} karakter olmalı.`;
  }
  return null;
}
