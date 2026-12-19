import { describe, expect, it } from 'vitest';
import {
  MAX_FILES,
  MAX_TOTAL_BYTES,
  allowedExtensions,
  sourcePaths,
  validateFileName,
  validateFolderName,
  validateWorkspace,
  type LanguageRulesInfo,
} from '../src/workspace-rules';

const c: LanguageRulesInfo = { fileName: 'main.c', allowedExtensions: ['.c', '.h', '.txt'] };
const file = (name: string, content = '') => ({ name, content });

describe('validateFileName', () => {
  it('geçerli adları kabul eder', () => {
    expect(validateFileName(c, 'main.c')).toBeNull();
    expect(validateFileName(c, 'util_2-x.h')).toBeNull();
    expect(validateFileName(c, 'VERI.TXT')).toBeNull();
  });

  it.each([
    '../main.c',
    '/etc/x.c',
    'a//b.c',
    './b.c',
    'a.b/c.c',
    'a/../b.c',
    '-rf.c',
    'a b.c',
    'a.b.c',
    '$x.c',
    '.c',
    'main',
    '"x".c',
    'x.c\n',
  ])('tehlikeli adı reddeder: %j', (name) => {
    expect(validateFileName(c, name)).not.toBeNull();
  });

  it('klasördeki dosyaları kabul eder, derinlik ve uzunluk sınırı', () => {
    expect(validateFileName(c, 'lib/util.c')).toBeNull();
    expect(validateFileName(c, 'a/b_2/c-3/x.h')).toBeNull();
    expect(validateFileName(c, 'a/b/c/d/x.c')).toMatch(/iç içe/);
    expect(validateFileName(c, 'a'.repeat(30) + '/' + 'b'.repeat(30) + '/' + 'c'.repeat(30) + '.c')).toMatch(
      /en fazla 80/,
    );
    expect(validateFileName(c, '-lib/x.c')).toMatch(/Geçersiz dosya adı/);
  });

  it('izin verilmeyen uzantıyı reddeder', () => {
    expect(validateFileName(c, 'x.py')).toMatch(/izin verilmiyor/);
  });
});

describe('validateWorkspace', () => {
  it('ana dosya şart', () => {
    expect(validateWorkspace(c, [file('util.c')])).toMatch(/Ana dosya/);
  });

  it('büyük/küçük harf farkıyla tekrar eden adı reddeder', () => {
    expect(validateWorkspace(c, [file('main.c'), file('Util.c'), file('util.c')])).toMatch(/birden fazla/);
  });

  it('dosya sayısı ve boyut sınırı', () => {
    const many = [file('main.c'), ...Array.from({ length: MAX_FILES }, (_, i) => file(`f${i}.c`))];
    expect(validateWorkspace(c, many)).toMatch(/en fazla/);
    expect(validateWorkspace(c, [file('main.c', 'ş'.repeat(MAX_TOTAL_BYTES / 2 + 1))])).toMatch(/KB/);
    expect(validateWorkspace(c, [file('main.c', 'a'.repeat(MAX_TOTAL_BYTES))])).toBeNull();
  });

  it('yalnızca harf büyüklüğüyle ayrılan klasörleri reddeder', () => {
    expect(validateWorkspace(c, [file('main.c'), file('Lib/a.c'), file('lib/b.c')])).toMatch(/klasörleri/);
    expect(validateWorkspace(c, [file('main.c'), file('lib/a.c'), file('lib/b.c')])).toBeNull();
  });

  it('dil yoksa hata', () => {
    expect(validateWorkspace(null, [file('main.c')])).toBe('Dil seçilmedi.');
  });
});

describe('sourcePaths', () => {
  it('önce ana dosya, sonra sıralı kaynaklar; başka uzantılar girmez', () => {
    const files = [file('z.c'), file('veri.txt'), file('main.c'), file('a.c'), file('a.h')];
    expect(sourcePaths(c, files)).toEqual(['/code/main.c', '/code/a.c', '/code/z.c']);
  });

  it('klasördeki kaynakları da yol olarak verir', () => {
    const files = [file('main.c'), file('lib/list.c'), file('lib/list.h')];
    expect(sourcePaths(c, files)).toEqual(['/code/main.c', '/code/lib/list.c']);
  });
});

it('allowedExtensions kaynak uzantısını başa koyar ve tekrarları atar', () => {
  expect(allowedExtensions({ fileName: 'main.py', allowedExtensions: ['.txt', '.PY', 'csv', '.json'] })).toEqual([
    '.py',
    '.txt',
    '.json',
  ]);
});

describe("not workspace'i", () => {
  const notes: LanguageRulesInfo = { fileName: 'Notlar.txt', allowedExtensions: ['.txt'], kind: 'notes' };

  it('Türkçe harfli, boşluklu adları ve klasörleri kabul eder', () => {
    expect(validateFileName(notes, 'Ders notları.txt')).toBeNull();
    expect(validateFileName(notes, 'Fizik 101/Hafta 1 (giriş).txt')).toBeNull();
    expect(validateFolderName('Çalışma planı', notes)).toBeNull();
  });

  it.each(['Not.md', 'a.b.txt', ' boşluk.txt', 'iki  boşluk.txt', '../x.txt', 'a/../b.txt', 'x;y.txt', '.txt'])(
    'geçersiz not adını reddeder: %j',
    (name) => {
      expect(validateFileName(notes, name)).not.toBeNull();
    },
  );

  it('ana dosya gerekmez ama en az bir not olmalı', () => {
    expect(validateWorkspace(notes, [file('Alışveriş.txt', 'süt')])).toBeNull();
    expect(validateWorkspace(notes, [])).toMatch(/En az bir not/);
  });
});
