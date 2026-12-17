import { describe, expect, it } from 'vitest';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { randomCode, seal, unseal } from '../src/security/crypto';
import { safeReturnUrl } from '../src/security/google';
import { hashPassword, legacyPasswordHash, verifyPassword } from '../src/security/password';
import { RateLimiter } from '../src/security/rate-limiter';
import { normalizeEmail, USERNAME_PATTERN } from '../src/services/users';

describe('şifreler', () => {
  it('argon2id özeti doğrulanır', async () => {
    const hash = await hashPassword('dogru-sifre');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'dogru-sifre')).toEqual({ valid: true, needsRehash: false });
    expect((await verifyPassword(hash, 'yanlis')).valid).toBe(false);
  });

  it('eski PBKDF2 biçimi doğrulanır ve yükseltme ister', async () => {
    const salt = randomBytes(16);
    const stored = legacyPasswordHash(pbkdf2Sync('eski', salt, 600, 32, 'sha256'), salt, 600);
    expect(await verifyPassword(stored, 'eski')).toEqual({ valid: true, needsRehash: true });
    expect(await verifyPassword(stored, 'yeni')).toEqual({ valid: false, needsRehash: false });
    expect((await verifyPassword('bozuk', 'eski')).valid).toBe(false);
  });
});

describe('yardımcılar', () => {
  it('şifreli çerez değeri yalnızca aynı anahtar ve amaçla açılır', () => {
    const secret = 'x'.repeat(40);
    const sealed = seal({ a: 1 }, secret, 'amac');
    expect(unseal(sealed, secret, 'amac')).toEqual({ a: 1 });
    expect(unseal(sealed, secret, 'baska')).toBeNull();
    expect(unseal(sealed, 'y'.repeat(40), 'amac')).toBeNull();
    expect(unseal('bozuk', secret, 'amac')).toBeNull();
  });

  it('kodlar 6 hanelidir', () => {
    for (let i = 0; i < 200; i++) expect(randomCode()).toMatch(/^\d{6}$/);
  });

  it('açık yönlendirmeye izin verilmez', () => {
    expect(safeReturnUrl('/hesap')).toBe('/hesap');
    expect(safeReturnUrl('//kotu.example')).toBeNull();
    expect(safeReturnUrl('/\\kotu.example')).toBeNull();
    expect(safeReturnUrl('https://kotu.example')).toBeNull();
  });

  it('e-posta ve kullanıcı adı kuralları', () => {
    expect(normalizeEmail('  Ali@Ornek.COM ')).toBe('ali@ornek.com');
    expect(normalizeEmail('ali@ornek')).toBeNull();
    expect(normalizeEmail('a b@ornek.com')).toBeNull();
    expect(USERNAME_PATTERN.test('ali.veli-42_')).toBe(true);
    expect(USERNAME_PATTERN.test('al')).toBe(false);
    expect(USERNAME_PATTERN.test('ali veli')).toBe(false);
  });

  it('hız sınırlayıcı', () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.tryAcquire('a')).toBe(0);
    expect(limiter.tryAcquire('a')).toBe(0);
    expect(limiter.tryAcquire('a')).toBeGreaterThan(0);
    expect(limiter.tryAcquire('b')).toBe(0);
    limiter.reset('a');
    expect(limiter.isLimited('a')).toBe(0);
    limiter.record('a');
    limiter.record('a');
    expect(limiter.isLimited('a')).toBeGreaterThan(0);
  });
});
