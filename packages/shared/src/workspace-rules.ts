/**
 * Çok dosyalı workspace'lerin güvenlik kuralları. Tarayıcı (anında uyarı), kaydetme, çalıştırma ve AI araçları
 * aynı kodu kullanır; sunucu her zaman yeniden kontrol eder.
 *
 * Dosya adları kullanıcıdan geldiği için sıkı bir beyaz liste kullanılır:
 *   - yalnızca harf, rakam, alt çizgi ve tire; ad '-' ile başlayamaz (komut seçeneği sanılmasın)
 *   - tek bir nokta ve dilin izin verdiği uzantı
 *   - klasör, "..", boşluk, tırnak, $ gibi karakterler yasak
 * Adlar komutlara kabuk olmadan, "/code/ad" biçiminde ayrı bir argüman olarak verilir.
 */

/** Kurallar için gereken dil bilgisi (veritabanındaki `languages` satırının bir kısmı). */
export interface LanguageRulesInfo {
  /** Ana dosya, örn. "main.py". Program bu dosyadan başlar. */
  fileName: string;
  /** Workspace'te kullanılabilecek uzantılar, örn. [".py", ".txt"]. Boşsa yalnızca ana dosyanın uzantısı. */
  allowedExtensions: readonly string[];
}

export interface SourceFile {
  name: string;
  content: string;
}

export const MAX_FILES = 20;
export const MAX_TOTAL_BYTES = 100 * 1024;
export const MAX_FILE_NAME_LENGTH = 60;
export const MAX_WORKSPACE_NAME_LENGTH = 60;

export const FILE_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,49}\.[A-Za-z0-9]{1,10}$/;

const encoder = new TextEncoder();

/** "util.PY" → ".py"; uzantı yoksa "". */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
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

/** Tek bir dosya adını kontrol eder; sorun yoksa null, varsa kullanıcıya gösterilecek mesaj döner. */
export function validateFileName(language: LanguageRulesInfo, name: string): string | null {
  if (!name || name.length > MAX_FILE_NAME_LENGTH || !FILE_NAME_PATTERN.test(name)) {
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

/** Workspace adını kontrol eder. */
export function validateWorkspaceName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Workspace adı boş olamaz.';
  if (trimmed.length > MAX_WORKSPACE_NAME_LENGTH)
    return `Workspace adı en fazla ${MAX_WORKSPACE_NAME_LENGTH} karakter olabilir.`;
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
  if (files.length === 0) return "Workspace'te dosya yok.";
  if (files.length > MAX_FILES) return `Bir workspace'te en fazla ${MAX_FILES} dosya olabilir.`;

  // "Util.py" ile "util.py" ayrı dosya sayılmaz: zip olarak indirilip Windows/macOS'ta açılınca çakışırdı
  const names = new Set<string>();
  let hasEntry = false;
  let totalBytes = 0;
  for (const file of files) {
    const error = validateFileName(language, file.name);
    if (error) return error;
    const key = file.name.toLowerCase();
    if (names.has(key)) return `"${file.name}" adında birden fazla dosya var.`;
    names.add(key);
    if (file.name === language.fileName) hasEntry = true;
    totalBytes += utf8Length(file.content);
  }

  if (!hasEntry) return `Ana dosya (${language.fileName}) bulunamadı. Program bu dosyadan başlar.`;
  if (totalBytes > MAX_TOTAL_BYTES) return `Dosyaların toplam boyutu en fazla ${MAX_TOTAL_BYTES / 1024} KB olabilir.`;
  return null;
}

/**
 * Derleme komutundaki {kaynaklar} yer tutucusuna gelecek dosyalar: kaynak uzantılı dosyalar, önce ana dosya,
 * sonra ada göre sıralı. Konteyner içindeki tam yol olarak döner (/code/util.c).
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
