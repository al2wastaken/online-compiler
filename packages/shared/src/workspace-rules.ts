/**
 * Çok dosyalı workspace'lerin güvenlik kuralları. Tarayıcı (anında uyarı), kaydetme, çalıştırma ve AI araçları
 * aynı kodu kullanır; sunucu her zaman yeniden kontrol eder.
 *
 * Dosya adları kullanıcıdan geldiği için sıkı bir beyaz liste kullanılır:
 *   - yalnızca harf, rakam, alt çizgi ve tire; ad '-' ile başlayamaz (komut seçeneği sanılmasın)
 *   - tek bir nokta ve dilin izin verdiği uzantı
 *   - "..", boşluk, tırnak, $ gibi karakterler yasak
 * Dosyalar klasörlerde durabilir: ad "lib/util.py" gibi "/" ile ayrılmış bir yoldur. Klasör adları da aynı
 * karakterlerden oluşur (nokta yok), en fazla MAX_FOLDER_DEPTH klasör iç içe olabilir. Ana dosya her zaman köktedir.
 * Klasörler ayrıca saklanmaz; içinde dosya olan yollardan çıkarılır.
 * Adlar komutlara kabuk olmadan, "/code/yol" biçiminde ayrı bir argüman olarak verilir.
 *
 * Not workspace'leri (kind = 'notes') hiç çalıştırılmaz: yalnızca .txt dosyaları vardır, ana dosya yoktur ve adlar
 * daha serbesttir (Türkçe harfler ve tek boşluklar: "Ders notları.txt"). Uzantıyı kullanıcı yazmaz, arayüz ekler.
 *
 * SQL çalışma ortamları (kind = 'sql') .sql dosyalarından oluşur; Çalıştır editörde açık .sql dosyasını çalışma
 * ortamının kalıcı veritabanında (SQLite dosyası, en fazla MAX_DATABASE_BYTES) çalıştırır. Seçilen lehçe
 * (PostgreSQL, MySQL, SQL Server, SQLite) sqlglot ile SQLite'a çevrilir (docker/sql/run.py).
 */

/** Kurallar için gereken dil bilgisi (veritabanındaki `languages` satırının bir kısmı). */
export interface LanguageRulesInfo {
  /** Ana dosya, örn. "main.py". Program bu dosyadan başlar. */
  fileName: string;
  /** Workspace'te kullanılabilecek uzantılar, örn. [".py", ".txt"]. Boşsa yalnızca ana dosyanın uzantısı. */
  allowedExtensions: readonly string[];
  /** 'notes': çalıştırılmayan düz metin not workspace'i; 'sql': kalıcı veritabanlı SQL çalışma ortamı. Yoksa 'code'. */
  kind?: LanguageKind;
}

export type LanguageKind = 'code' | 'notes' | 'sql';

/** SQL çalışma ortamlarının lehçeleri (docker/sql/run.py ile aynı adlar). */
export type SqlDialect = 'postgres' | 'mysql' | 'tsql' | 'sqlite';

export const SQL_DIALECT_NAMES: Record<SqlDialect, string> = {
  postgres: 'PostgreSQL',
  mysql: 'MySQL',
  tsql: 'SQL Server',
  sqlite: 'SQLite',
};

/** SQL çalışma ortamının veritabanı dosyası en fazla bu kadar olabilir (docker/sql/run.py ile aynı). */
export const MAX_DATABASE_BYTES = 2 * 1024 * 1024;

/** SQLite veritabanı dosyalarının ilk 16 baytı. */
export const SQLITE_HEADER = 'SQLite format 3\u0000';

export function isSql(language: Pick<LanguageRulesInfo, 'kind'> | null | undefined): boolean {
  return language?.kind === 'sql';
}

/** Not dosyalarının tek uzantısı. */
export const NOTE_EXTENSION = '.txt';

export function isNotes(language: Pick<LanguageRulesInfo, 'kind'> | null | undefined): boolean {
  return language?.kind === 'notes';
}

export interface SourceFile {
  name: string;
  content: string;
}

export const MAX_FILES = 20;
export const MAX_TOTAL_BYTES = 100 * 1024;
export const MAX_FILE_NAME_LENGTH = 60;
/** Klasörlerle birlikte tam yolun uzunluğu (veritabanında workspace_files.name varchar(80)). */
export const MAX_PATH_LENGTH = 80;
/** En fazla kaç klasör iç içe olabilir ("a/b/c/dosya.py" = 3). */
export const MAX_FOLDER_DEPTH = 3;
export const MAX_WORKSPACE_NAME_LENGTH = 60;

export const FILE_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,49}\.[A-Za-z0-9]{1,10}$/;
export const FOLDER_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,49}$/;
/** Not adları ve not klasörleri: harf (Türkçe dahil), rakam, _ - ( ) ve kelimeler arasında tek boşluk; nokta yok. */
export const NOTE_NAME_PATTERN = /^[\p{L}\p{N}_()-]+(?: [\p{L}\p{N}_()-]+)*$/u;

const encoder = new TextEncoder();

/** "lib/util.PY" → ".py"; uzantı yoksa "". */
export function extensionOf(name: string): string {
  const base = baseName(name);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/** "lib/util.py" → "util.py". */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** "lib/sub/util.py" → "lib/sub"; kökteki dosya için "". */
export function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

/** Yoldaki tüm klasörler, dıştan içe: "a/b/x.py" → ["a", "a/b"]. */
export function parentFolders(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** Klasör adını (tek parça, "/" yok) kontrol eder; not workspace'lerinde not adı kuralları geçerlidir. */
export function validateFolderName(name: string, language?: LanguageRulesInfo | null): string | null {
  if (isNotes(language)) {
    return name && name.length <= 50 && NOTE_NAME_PATTERN.test(name)
      ? null
      : `Geçersiz klasör adı: "${shorten(name)}". Harf, rakam, boşluk, _ - ( ) kullanılabilir; nokta olamaz.`;
  }
  if (!name || !FOLDER_NAME_PATTERN.test(name)) {
    return `Geçersiz klasör adı: "${shorten(name)}". Yalnızca harf, rakam, _ ve - kullanılabilir (nokta olmadan, örn. yardimcilar).`;
  }
  return null;
}

/** Dilin kaynak dosya uzantısı (ana dosyanınki), örn. ".py". */
export function sourceExtension(language: LanguageRulesInfo): string {
  return extensionOf(language.fileName);
}

/** Dilin workspace'te izin verdiği uzantılar; ilki her zaman kaynak uzantısıdır. */
export function allowedExtensions(language: LanguageRulesInfo): string[] {
  const list: string[] = [];
  const source = sourceExtension(language);
  if (source) list.push(source);
  for (const part of language.allowedExtensions) {
    const extension = part.trim().toLowerCase();
    if (extension.length > 1 && extension.startsWith('.') && !list.includes(extension)) list.push(extension);
  }
  return list;
}

/**
 * Tek bir dosya yolunu kontrol eder ("util.py" veya "lib/util.py"); sorun yoksa null, varsa kullanıcıya gösterilecek
 * mesaj döner.
 */
export function validateFileName(language: LanguageRulesInfo, path: string): string | null {
  if (isNotes(language)) return validateNoteName(path);
  if (!path) return 'Bir dosya adı yazın.';
  if (path.length > MAX_PATH_LENGTH)
    return `Dosya yolu en fazla ${MAX_PATH_LENGTH} karakter olabilir: "${shorten(path)}".`;
  const parts = path.split('/');
  const name = parts.pop()!;
  if (parts.length > MAX_FOLDER_DEPTH)
    return `En fazla ${MAX_FOLDER_DEPTH} klasör iç içe olabilir: "${shorten(path)}".`;
  if (parts.some((folder) => !FOLDER_NAME_PATTERN.test(folder))) {
    return (
      `Geçersiz dosya adı: "${shorten(path)}". Klasör adlarında yalnızca harf, rakam, _ ve - kullanılabilir ` +
      `(örn. yardimcilar/util${sourceExtension(language)}).`
    );
  }
  if (name.length > MAX_FILE_NAME_LENGTH || !FILE_NAME_PATTERN.test(name)) {
    return (
      `Geçersiz dosya adı: "${shorten(name)}". Yalnızca harf, rakam, _ ve - kullanılabilir ` +
      `(örn. yardimci${sourceExtension(language)}).`
    );
  }
  const allowed = allowedExtensions(language);
  if (!allowed.includes(extensionOf(name))) {
    return `"${name}" uzantısına bu dilde izin verilmiyor. İzin verilenler: ${allowed.join(', ')}`;
  }
  return null;
}

/** Not yolunu kontrol eder ("Fizik/1. hafta" değil, "Fizik/Hafta 1.txt"). */
function validateNoteName(path: string): string | null {
  if (!path) return 'Bir not adı yazın.';
  if (path.length > MAX_PATH_LENGTH)
    return `Not yolu en fazla ${MAX_PATH_LENGTH} karakter olabilir: "${shorten(path)}".`;
  if (!path.endsWith(NOTE_EXTENSION)) return `Not dosyaları ${NOTE_EXTENSION} olarak saklanır: "${shorten(path)}".`;
  const parts = path.slice(0, -NOTE_EXTENSION.length).split('/');
  const name = parts.pop()!;
  if (parts.length > MAX_FOLDER_DEPTH)
    return `En fazla ${MAX_FOLDER_DEPTH} klasör iç içe olabilir: "${shorten(path)}".`;
  for (const part of [...parts, name]) {
    if (!part || part.length > 50 || !NOTE_NAME_PATTERN.test(part)) {
      return (
        `Geçersiz not adı: "${shorten(part)}". Harf, rakam, boşluk, _ - ( ) kullanılabilir; nokta ve baştaki/sondaki ` +
        'boşluk olamaz.'
      );
    }
  }
  return null;
}

/** Workspace adını kontrol eder. */
export function validateWorkspaceName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Çalışma ortamı adı boş olamaz.';
  if (trimmed.length > MAX_WORKSPACE_NAME_LENGTH)
    return `Çalışma ortamı adı en fazla ${MAX_WORKSPACE_NAME_LENGTH} karakter olabilir.`;
  return null;
}

/**
 * Workspace dosyalarının tamamını kontrol eder: sayı, adlar, tekrar eden ad, ana dosya ve toplam boyut.
 * Sorun yoksa null, varsa kullanıcıya gösterilebilecek bir mesaj döner.
 */
export function validateWorkspace(
  language: LanguageRulesInfo | null | undefined,
  files: readonly SourceFile[],
): string | null {
  if (!language) return 'Dil seçilmedi.';
  if (files.length === 0) return isNotes(language) ? 'En az bir not olmalı.' : "Çalışma ortamında dosya yok.";
  if (files.length > MAX_FILES) return `Bir çalışma ortamında en fazla ${MAX_FILES} dosya olabilir.`;

  // "Util.py" ile "util.py" ayrı dosya sayılmaz: zip olarak indirilip Windows/macOS'ta açılınca çakışırdı
  const names = new Set<string>();
  /** Klasör adının küçük harfli biçimi → ilk görülen yazılışı ("Lib" ile "lib" iki ayrı klasör olamaz). */
  const folders = new Map<string, string>();
  let hasEntry = false;
  let totalBytes = 0;
  for (const file of files) {
    const error = validateFileName(language, file.name);
    if (error) return error;
    const key = file.name.toLowerCase();
    if (names.has(key)) return `"${file.name}" adında birden fazla dosya var.`;
    names.add(key);
    for (const folder of parentFolders(file.name)) {
      const seen = folders.get(folder.toLowerCase());
      if (seen === undefined) folders.set(folder.toLowerCase(), folder);
      else if (seen !== folder) return `"${seen}" ve "${folder}" klasörleri yalnızca büyük/küçük harfle ayrılıyor.`;
    }
    if (file.name === language.fileName) hasEntry = true;
    totalBytes += utf8Length(file.content);
  }

  if (!hasEntry && !isNotes(language))
    return `Ana dosya (${language.fileName}) bulunamadı. Program bu dosyadan başlar.`;
  if (totalBytes > MAX_TOTAL_BYTES) return `Dosyaların toplam boyutu en fazla ${MAX_TOTAL_BYTES / 1024} KB olabilir.`;
  return null;
}

/**
 * Derleme komutundaki {kaynaklar} yer tutucusuna gelecek dosyalar: kaynak uzantılı dosyalar, önce ana dosya,
 * sonra yola göre sıralı. Konteyner içindeki tam yol olarak döner (/code/util.c, /code/lib/list.c).
 */
export function sourcePaths(language: LanguageRulesInfo, files: readonly SourceFile[], codeDir = '/code'): string[] {
  const extension = sourceExtension(language);
  const others = files
    .map((file) => file.name)
    .filter((name) => name !== language.fileName && extensionOf(name) === extension)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return [language.fileName, ...others].map((name) => `${codeDir}/${name}`);
}

export function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

function shorten(text: string | null | undefined): string {
  if (!text) return '';
  return text.length > 40 ? text.slice(0, 40) + '…' : text;
}
