// Workspace'ler ve dosyalar.
//
// Bir workspace = ad + dil + birden fazla dosya. Dil, workspace oluşturulurken seçilir ve değişmez;
// dilin ana dosyası (main.py, Main.java ...) her zaman vardır ve program oradan başlar.
//
// Kaydetme:
//   - Giriş yapılmışsa her değişiklik kısa bir beklemeden sonra /api/workspaces ile veritabanına yazılır.
//   - Giriş yapılmamışsa workspace'ler bu tarayıcıda (localStorage) saklanır. Giriş yapılınca hesaba aktarılır.
//
// Adların kuralları sunucuda da (@oc/shared WorkspaceRules) aynen kontrol edilir; buradaki kontrol yalnızca
// kullanıcıya erken ve anlaşılır bir mesaj göstermek içindir. Adlar ekrana yalnızca metin olarak yazılır.
import {
  MAX_FILES,
  MAX_FOLDER_DEPTH,
  MAX_TOTAL_BYTES,
  MAX_WORKSPACE_NAME_LENGTH,
  allowedExtensions,
  baseName,
  extensionOf,
  folderOf,
  isNotes,
  NOTE_EXTENSION,
  parentFolders,
  validateFolderName,
  sourceExtension,
  utf8Length,
  validateFileName,
  type SourceFile,
} from '@oc/shared';
import { api, errorText } from '../api.ts';
import type { SessionUser } from '../session.svelte.ts';
import { catalog, inputHint, languageById, type Language } from './catalog.svelte.ts';
import { databases, fetchSample } from './databases.svelte.ts';
import { askConfirm, askName, notify, storage } from './ui.svelte.ts';

export interface Workspace {
  /** Bu sayfadaki kimlik (sunucudaki id henüz yokken de vardır). */
  key: string;
  /** Sunucudaki id; misafirde veya henüz kaydedilmemişse null. */
  id: number | null;
  /** Misafir workspace'inin kalıcı kimliği (terminal çıktısı ve AI sohbeti bu anahtarla saklanır). */
  uid: string;
  name: string;
  languageId: number;
  activeFile: string;
  files: SourceFile[];
  dirty: boolean;
  saving: boolean;
  error: string | null;
}

const GUEST_KEY = 'oc-guest-workspaces';
const OPEN_SHARE_KEY = 'oc-open-share';

/** Yedek zip'inin kökündeki açıklama dosyası: hangi klasör hangi workspace (ad, dil, açık dosya). */
export const BACKUP_MANIFEST = 'online-compiler-yedek.json';

export interface BackupManifest {
  app: 'online-compiler';
  version: 1;
  createdAt: string;
  workspaces: { folder: string; name: string; language: string; languageId: number; activeFile: string }[];
}

export interface SharedCopy {
  name: string;
  languageId: number;
  activeFile: string | null;
  files: SourceFile[];
}

/**
 * Paylaşım sayfasındaki "Editörde aç": kopya sekme depolamasına (sessionStorage) bırakılır, editör açılınca yeni
 * bir workspace olarak eklenir (misafirde tarayıcıya, üyede hesaba).
 */
export function queueSharedCopy(copy: SharedCopy): boolean {
  try {
    sessionStorage.setItem(OPEN_SHARE_KEY, JSON.stringify(copy));
    return true;
  } catch {
    return false;
  }
}

function takeSharedCopy(): SharedCopy | null {
  try {
    const raw = sessionStorage.getItem(OPEN_SHARE_KEY);
    sessionStorage.removeItem(OPEN_SHARE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as SharedCopy;
    const valid =
      typeof value?.name === 'string' &&
      typeof value.languageId === 'number' &&
      Array.isArray(value.files) &&
      value.files.every((f) => typeof f?.name === 'string' && typeof f.content === 'string');
    return valid ? value : null;
  } catch {
    return null;
  }
}
const SAVE_DELAY_MS = 800;

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return 'w' + Date.now().toString(36) + keyCounter;
}

export function copyFiles(files: readonly SourceFile[]): SourceFile[] {
  return files.map((f) => ({ name: f.name, content: f.content }));
}

export function findFile(ws: Workspace, name: string): SourceFile | undefined {
  return ws.files.find((f) => f.name === name);
}

/** Ana dosya (program buradan başlar). Not workspace'lerinde ana dosya yoktur: "". */
export function entryName(ws: Pick<Workspace, 'languageId' | 'files'>): string {
  const language = languageById(ws.languageId);
  if (isNotes(language)) return '';
  return language?.fileName ?? ws.files[0]?.name ?? '';
}

/** Açık dosya kaybolunca açılacak dosya: ana dosya; not workspace'inde ilk not. */
export function fallbackFile(ws: Pick<Workspace, 'languageId' | 'files'>): string {
  return entryName(ws) || ws.files[0]?.name || '';
}

/** Ana dosya eksikse ekler; not workspace'inde yalnızca hiç not kalmadıysa boş bir not açar. */
function ensureEntry(ws: Pick<Workspace, 'languageId' | 'files'>): void {
  const language = languageById(ws.languageId);
  if (!language) return;
  if (isNotes(language)) {
    if (!ws.files.length) ws.files.push({ name: language.fileName, content: '' });
  } else if (!ws.files.some((f) => f.name === language.fileName)) {
    ws.files.unshift({ name: language.fileName, content: '' });
  }
}

export function isNotesWorkspace(ws: Pick<Workspace, 'languageId'> | null | undefined): boolean {
  return !!ws && isNotes(languageById(ws.languageId));
}

/** Ekranda gösterilecek ad: not workspace'lerinde uzantı gizlenir ("Ders notları.txt" -> "Ders notları"). */
export function displayName(ws: Pick<Workspace, 'languageId'> | null | undefined, path: string): string {
  return isNotesWorkspace(ws) && path.endsWith(NOTE_EXTENSION) ? path.slice(0, -NOTE_EXTENSION.length) : path;
}

/**
 * Bilgisayardan gelen dosya adını not adına çevirir: uzantı atılır, izin verilmeyen karakterler boşluk olur,
 * sonuna .txt eklenir ("Ders 1. hafta.md" -> "Ders 1 hafta.txt").
 */
export function toNoteName(path: string): string {
  return (
    path
      .split('/')
      .map((part, i, parts) => {
        const base = i === parts.length - 1 ? part.replace(/\.[^.]*$/, '') : part;
        return (
          base
            .replace(/[^\p{L}\p{N}_()-]+/gu, ' ')
            .trim()
            .replace(/ {2,}/g, ' ') || 'Not'
        );
      })
      .join('/') + NOTE_EXTENSION
  );
}

/** Workspace'teki klasörler (dosyalardan çıkarılır) ve henüz içine dosya konmamış boş klasörler, sıralı. */
export function foldersOf(ws: Workspace, empty: readonly string[] = []): string[] {
  const set = new Set<string>(empty);
  for (const file of ws.files) for (const folder of parentFolders(file.name)) set.add(folder);
  return [...set].sort((a, b) => a.localeCompare(b, 'tr'));
}

export function totalBytes(files: readonly SourceFile[]): number {
  return files.reduce((sum, f) => sum + utf8Length(f.content), 0);
}

function starterFiles(language: Language): SourceFile[] {
  return [{ name: language.fileName, content: language.examples[0]?.code ?? '' }];
}

/** Dilin kullanılabilen uzantıları, virgülle ayrılmış (".py, .txt, .csv"). */
export function extensionsText(language: Language | undefined): string {
  return language ? allowedExtensions(language).join(', ') : '';
}

class WorkspaceStore {
  list = $state<Workspace[]>([]);
  activeKey = $state<string | null>(null);
  /** Dosyalar editör dışından değişince (AI, geri al) artar; editör içeriği yeniden yükler. */
  revision = $state(0);
  saveStatus = $state<{ text: string; kind: '' | 'ok' | 'pending' | 'error' }>({ text: '', kind: '' });
  /**
   * Henüz içine dosya konmamış klasörler (workspace anahtarı → yollar). Klasörler ayrıca saklanmadığından yalnızca bu
   * sayfada yaşar; içine ilk dosya konunca dosyanın yolundan çıkar.
   */
  emptyFolders = $state<Record<string, string[]>>({});
  loaded = $state(false);

  user: SessionUser | null = null;
  private cloudReady = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Kaydetme sürerken gelen değişiklik: kayıt bitince bir kez daha kaydedilir. */
  private saveAgain = new Set<string>();
  private savePromises = new Map<string, Promise<void>>();
  /** Kaydedilirken silinen workspace'ler: kayıt bitince sunucudan da silinir. */
  private deletedWhileSaving = new Set<string>();

  active = $derived(this.list.find((w) => w.key === this.activeKey) ?? null);

  private get activeStorageKey(): string {
    return 'oc-active-workspace:' + (this.user ? 'u' + this.user.id : 'guest');
  }

  byKey(key: string | null): Workspace | null {
    return this.list.find((w) => w.key === key) ?? null;
  }

  /** Terminal çıktısının ve misafir AI sohbetinin bu tarayıcıda saklandığı anahtar. Kaydedilmemişse null. */
  storageKeyOf(ws: Workspace): string | null {
    if (this.user) return ws.id ? `u${this.user.id}-${ws.id}` : null;
    return 'g-' + ws.uid;
  }

  // ------------------------------------------------------------------
  // Kaydetme durumu
  // ------------------------------------------------------------------

  private setSaveStatus(text: string, kind: '' | 'ok' | 'pending' | 'error'): void {
    this.saveStatus = { text, kind };
  }

  private updateSaveStatus(): void {
    if (this.active && totalBytes(this.active.files) > MAX_TOTAL_BYTES) {
      this.setSaveStatus(
        `Dosyaların toplamı ${MAX_TOTAL_BYTES / 1024} KB sınırını aşıyor; kaydedilemez ve çalıştırılamaz.`,
        'error',
      );
      return;
    }
    if (!this.user || !this.cloudReady) return; // misafirde durum saveGuestNow içinde yazılır
    const saving = this.list.some((w) => w.saving);
    const error = this.list.find((w) => w.error)?.error;
    const dirty = this.list.some((w) => w.dirty);
    if (saving) this.setSaveStatus('Kaydediliyor…', 'pending');
    else if (error) this.setSaveStatus('Kaydedilemedi: ' + error, 'error');
    else if (dirty) this.setSaveStatus('Kaydedilmemiş değişiklikler', 'pending');
    else this.setSaveStatus('Tüm değişiklikler buluta kaydedildi', 'ok');
  }

  // ------------------------------------------------------------------
  // Misafir: tarayıcıda saklama
  // ------------------------------------------------------------------

  private loadGuest(): Workspace[] {
    let stored: unknown = null;
    try {
      stored = JSON.parse(storage.get(GUEST_KEY) ?? 'null');
    } catch {
      /* bozuk kayıt */
    }
    const items = (stored as { workspaces?: unknown } | null)?.workspaces;
    if (!Array.isArray(items)) return [];
    const list: Workspace[] = [];
    for (const raw of items as Record<string, unknown>[]) {
      // Bozuk veya artık desteklenmeyen dildeki kayıtlar atlanır
      if (!raw || typeof raw.name !== 'string' || typeof raw.languageId !== 'number') continue;
      if (!languageById(raw.languageId) || !Array.isArray(raw.files)) continue;
      const files = (raw.files as Record<string, unknown>[])
        .filter((f) => f && typeof f.name === 'string' && typeof f.content === 'string')
        .map((f) => ({ name: f.name as string, content: f.content as string }));
      const ws: Workspace = {
        key: newKey(),
        id: null,
        uid: typeof raw.uid === 'string' ? raw.uid : newKey(),
        name: raw.name,
        languageId: raw.languageId,
        activeFile: typeof raw.activeFile === 'string' ? raw.activeFile : '',
        files,
        dirty: false,
        saving: false,
        error: null,
      };
      ensureEntry(ws);
      list.push(ws);
    }
    return list;
  }

  private saveGuestNow(): void {
    clearTimeout(this.saveTimer);
    const payload = {
      version: 1,
      workspaces: this.list.map((w) => ({
        uid: w.uid,
        name: w.name,
        languageId: w.languageId,
        activeFile: w.activeFile,
        files: w.files,
      })),
    };
    if (storage.set(GUEST_KEY, JSON.stringify(payload))) {
      for (const w of this.list) w.dirty = false;
      this.setSaveStatus('Bu tarayıcıya kaydedildi', 'ok');
    } else {
      this.setSaveStatus('Tarayıcıya kaydedilemedi (depolama alanı dolmuş olabilir).', 'error');
    }
    this.updateSaveStatus();
  }

  // ------------------------------------------------------------------
  // Bulut: /api/workspaces
  // ------------------------------------------------------------------

  private saveCloud(ws: Workspace, keepalive = false): Promise<void> {
    const pending = this.savePromises.get(ws.key);
    if (ws.saving && pending) {
      this.saveAgain.add(ws.key);
      return pending;
    }
    ws.dirty = false;
    ws.saving = true;
    this.updateSaveStatus();
    const body = { name: ws.name, languageId: ws.languageId, activeFile: ws.activeFile, files: copyFiles(ws.files) };
    const small = keepalive && JSON.stringify(body).length < 60_000;
    const promise = (async () => {
      try {
        if (ws.id) await api.put(`/api/workspaces/${ws.id}`, body, small);
        else {
          ws.id = (await api.post<{ id: number }>('/api/workspaces', body, small)).id;
          if (ws.key === this.activeKey) this.rememberActive();
        }
        ws.error = null;
        if (this.deletedWhileSaving.delete(ws.key)) await api.delete(`/api/workspaces/${ws.id}`);
      } catch (error) {
        ws.error = errorText(error);
        ws.dirty = true;
      } finally {
        ws.saving = false;
        this.savePromises.delete(ws.key);
      }
      if (this.saveAgain.delete(ws.key) && !ws.error && this.list.includes(ws)) {
        ws.dirty = true;
        await this.saveCloud(ws);
      }
      this.updateSaveStatus();
    })();
    this.savePromises.set(ws.key, promise);
    return promise;
  }

  private flushCloud(keepalive = false): Promise<unknown> {
    clearTimeout(this.saveTimer);
    return Promise.all(this.list.filter((w) => w.dirty).map((w) => this.saveCloud(w, keepalive)));
  }

  /** Bir workspace değişti: kısa bir beklemeden sonra kaydet (yazarken her tuşta istek gitmesin). */
  markDirty(ws: Workspace): void {
    ws.dirty = true;
    clearTimeout(this.saveTimer);
    if (!this.user) {
      this.saveTimer = setTimeout(() => this.saveGuestNow(), 400);
      return;
    }
    if (!this.cloudReady) return;
    this.updateSaveStatus();
    this.saveTimer = setTimeout(() => void this.flushCloud(), SAVE_DELAY_MS);
  }

  saveNow(): void {
    if (this.user) {
      if (this.cloudReady) void this.flushCloud();
    } else this.saveGuestNow();
  }

  /** Sayfa kapanırken: bekleyen kayıtlar hemen gönderilir. Kaydedilemeyen değişiklik varsa true. */
  flushOnUnload(): boolean {
    if (!this.user) {
      if (this.list.some((w) => w.dirty)) this.saveGuestNow();
      return false;
    }
    if (!this.cloudReady) return false;
    void this.flushCloud(true);
    return this.list.some((w) => w.error);
  }

  // ------------------------------------------------------------------
  // Seçim
  // ------------------------------------------------------------------

  private rememberActive(): void {
    const ws = this.active;
    if (!ws) storage.remove(this.activeStorageKey);
    else storage.set(this.activeStorageKey, this.user ? String(ws.id ?? '') : String(this.list.indexOf(ws)));
  }

  private restoreActive(): Workspace | null {
    const saved = storage.get(this.activeStorageKey);
    if (saved) {
      const found = this.list.find((w, i) => (this.user ? String(w.id) === saved : String(i) === saved));
      if (found) return found;
    }
    return this.list[0] ?? null;
  }

  select(ws: Workspace | null): void {
    this.activeKey = ws?.key ?? null;
    if (ws && !findFile(ws, ws.activeFile)) ws.activeFile = fallbackFile(ws);
    this.rememberActive();
    this.updateSaveStatus();
  }

  selectFile(name: string): void {
    const ws = this.active;
    if (!ws || ws.activeFile === name || !findFile(ws, name)) return;
    ws.activeFile = name;
    this.markDirty(ws); // en son açık dosya da saklanır
  }

  /** Editörde yazılan metin. */
  setContent(ws: Workspace, name: string, content: string): void {
    const file = findFile(ws, name);
    if (!file || file.content === content) return;
    file.content = content;
    this.markDirty(ws);
  }

  // ------------------------------------------------------------------
  // Workspace işlemleri
  // ------------------------------------------------------------------

  private uniqueName(base: string): string {
    const names = new Set(this.list.map((w) => w.name.toLocaleLowerCase('tr')));
    let name = base.slice(0, MAX_WORKSPACE_NAME_LENGTH);
    for (let n = 2; names.has(name.toLocaleLowerCase('tr')); n++) {
      const suffix = ' ' + n;
      name = base.slice(0, MAX_WORKSPACE_NAME_LENGTH - suffix.length) + suffix;
    }
    return name;
  }

  private canAddWorkspace(): boolean {
    const max = catalog.limits.maxWorkspaces;
    if (this.list.length >= max) {
      notify(`En fazla ${max} çalışma ortamı oluşturabilirsiniz. Kullanmadıklarınızı silin.`, 'error');
      return false;
    }
    return true;
  }

  private add(name: string, languageId: number, files: SourceFile[], activeFile: string): Workspace {
    this.list.push({
      key: newKey(),
      id: null,
      uid: newKey(),
      name,
      languageId,
      activeFile,
      files,
      dirty: false,
      saving: false,
      error: null,
    });
    const ws = this.list[this.list.length - 1]!; // dizideki (reaktif) nesne
    this.select(ws);
    this.markDirty(ws);
    return ws;
  }

  private workspaceNameError(name: string, except: Workspace | null): string | null {
    if (!name) return 'Bir ad yazın.';
    if (name.length > MAX_WORKSPACE_NAME_LENGTH) return `Ad en fazla ${MAX_WORKSPACE_NAME_LENGTH} karakter olabilir.`;
    const lower = name.toLocaleLowerCase('tr');
    if (this.list.some((w) => w !== except && w.name.toLocaleLowerCase('tr') === lower))
      return 'Bu adda bir çalışma ortamı zaten var.';
    return null;
  }

  async create(): Promise<boolean> {
    if (!this.canAddWorkspace()) return false;
    const answer = await askName({
      title: 'Yeni çalışma ortamı',
      label: 'Ad',
      value: this.uniqueName(`Çalışma ortamı ${this.list.length + 1}`),
      withLanguage: true,
      withExample: true,
      suggestName: (base) => this.uniqueName(base),
      languageId: this.active?.languageId ?? catalog.languages[0]?.id,
      hint: 'Dil sonradan değiştirilemez.',
      confirmText: 'Oluştur',
      validate: (name) => this.workspaceNameError(name, null),
    });
    const language = answer && languageById(answer.languageId);
    if (!answer || !language) return false;
    const example = language.examples.find((e) => e.id === answer.exampleId) ?? language.examples[0];
    const files = example ? [{ name: language.fileName, content: example.code }] : starterFiles(language);
    // Hazır veritabanı önce indirilir: çalışma ortamı açılır açılmaz Çalıştır'a basılsa da tablolar yerinde olur
    const database = example?.sampleDatabase ? await fetchSample(example.sampleDatabase) : null;
    const ws = this.add(answer.name, language.id, files, language.fileName);
    if (database) void databases.save(ws, database);
    const hint = example ? inputHint(example) : '';
    if (hint) notify(`"${answer.name}" oluşturuldu. ${hint}`, 'info');
    return true;
  }

  async rename(ws: Workspace): Promise<void> {
    const answer = await askName({
      title: "Çalışma ortamını yeniden adlandır",
      label: 'Ad',
      value: ws.name,
      confirmText: 'Kaydet',
      validate: (name) => this.workspaceNameError(name, ws),
    });
    if (!answer || answer.name === ws.name) return;
    ws.name = answer.name;
    this.markDirty(ws);
  }

  /** Kopyayı döndürür (SQL çalışma ortamında veritabanı da kopyalansın diye); sınır doluysa null. */
  copy(ws: Workspace): Workspace | null {
    if (!this.canAddWorkspace()) return null;
    const copy = this.add(this.uniqueName(ws.name + ' (kopya)'), ws.languageId, copyFiles(ws.files), ws.activeFile);
    notify(`"${ws.name}" kopyalandı.`, 'success');
    return copy;
  }

  /** onDelete: terminal oturumu ve saklanan çıktı da silinsin diye çağıran tarafa haber verilir. */
  async remove(ws: Workspace, onDelete?: (ws: Workspace) => void): Promise<void> {
    const ok = await askConfirm({
      title: 'Çalışma ortamı silinsin mi?',
      message: `"${ws.name}" çalışma ortamı ve içindeki ${ws.files.length} dosya silinecek. Bu işlem geri alınamaz.`,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok || !this.list.includes(ws)) return;
    const index = this.list.indexOf(ws);
    const wasActive = ws.key === this.activeKey;
    onDelete?.(ws);
    this.list.splice(index, 1);
    if (this.user && ws.saving) this.deletedWhileSaving.add(ws.key);
    else if (this.user && ws.id) {
      api.delete(`/api/workspaces/${ws.id}`).catch((error) => {
        notify('Çalışma ortamı sunucudan silinemedi: ' + errorText(error), 'error');
      });
    }
    if (!this.user) this.saveGuestNow();
    if (wasActive) this.select(this.list[Math.min(index, this.list.length - 1)] ?? null);
    this.rememberActive();
  }

  // ------------------------------------------------------------------
  // Dosya işlemleri
  // ------------------------------------------------------------------

  fileNameError(ws: Workspace, name: string, except: SourceFile | null): string | null {
    const language = languageById(ws.languageId);
    if (!name) return 'Bir dosya adı yazın.';
    if (language) {
      const error = validateFileName(language, name);
      if (error) return error;
    }
    const lower = name.toLowerCase();
    if (ws.files.some((f) => f !== except && f.name.toLowerCase() === lower)) return 'Bu adda bir dosya zaten var.';
    // "Lib/x.py" ile "lib/y.py": zip açılınca aynı klasöre düşer, iki ayrı klasör olamaz
    const existing = foldersOf({ ...ws, files: ws.files.filter((f) => f !== except) }, this.emptyFolders[ws.key] ?? []);
    for (const folder of parentFolders(name)) {
      const other = existing.find((f) => f.toLowerCase() === folder.toLowerCase() && f !== folder);
      if (other) return `"${other}" klasörü zaten var; aynı yazılışı kullanın.`;
    }
    return null;
  }

  /** Boş klasörlerden, artık içinde dosya olanları çıkarır. */
  private pruneEmptyFolders(ws: Workspace): void {
    const list = this.emptyFolders[ws.key];
    if (!list?.length) return;
    const used = new Set(foldersOf(ws));
    const rest = list.filter((f) => !used.has(f));
    if (rest.length !== list.length) this.emptyFolders[ws.key] = rest;
  }

  /** Uzantısız yazılan ada dilin kaynak uzantısını ekler ("util" -> "util.py"). */
  private withExtension(ws: Workspace, name: string): string {
    const language = languageById(ws.languageId);
    name = name.trim();
    name = name.replace(/^\/+|\/+$/g, '');
    // Not workspace'inde uzantıyı kullanıcı yazmaz; her zaman .txt eklenir
    if (isNotes(language)) return name && !name.endsWith(NOTE_EXTENSION) ? name + NOTE_EXTENSION : name;
    if (name && !baseName(name).includes('.') && language) name += sourceExtension(language);
    return name;
  }

  private canAddFile(ws: Workspace): boolean {
    if (ws.files.length >= MAX_FILES) {
      notify(`Bir çalışma ortamında en fazla ${MAX_FILES} dosya olabilir.`, 'error');
      return false;
    }
    return true;
  }

  /** folder: dosyanın konacağı klasör ("" = kök). Adın başına "lib/" gibi bir yol yazılarak da klasöre konabilir. */
  async createFile(folder = ''): Promise<boolean> {
    const ws = this.active;
    if (!ws || !this.canAddFile(ws)) return false;
    const language = languageById(ws.languageId);
    const ext = language ? sourceExtension(language) : '';
    const prefix = folder ? folder + '/' : '';
    const notes = isNotes(language);
    const answer = await askName({
      title: (notes ? 'Yeni not' : 'Yeni dosya') + (folder ? `: ${folder}/` : ''),
      label: notes ? 'Not adı' : 'Dosya adı',
      placeholder: notes ? 'Ders notları' : 'yardimci' + ext,
      hint: notes
        ? 'Harf, rakam ve boşluk kullanılabilir. Klasöre koymak için yolunu yazın (örn. Fizik/Hafta 1).'
        : `Uzantı yazmazsanız ${ext} eklenir. Kullanılabilen uzantılar: ${extensionsText(language)}. ` +
          `Klasöre koymak için yolunu yazın (örn. ${folder ? 'alt/' : 'lib/'}yardimci${ext}).`,
      confirmText: 'Oluştur',
      validate: (name) => this.fileNameError(ws, prefix + this.withExtension(ws, name), null),
    });
    if (!answer) return false;
    const name = prefix + this.withExtension(ws, answer.name);
    ws.files.push({ name, content: '' });
    ws.activeFile = name;
    this.pruneEmptyFolders(ws);
    this.markDirty(ws);
    return true;
  }

  /** Boş klasör açar (yalnızca bu sayfada; içine dosya konunca kalıcı olur). parent: üst klasör ("" = kök). */
  async createFolder(parent = ''): Promise<string | null> {
    const ws = this.active;
    if (!ws) return null;
    const depth = parent ? parent.split('/').length : 0;
    if (depth >= MAX_FOLDER_DEPTH) {
      notify(`En fazla ${MAX_FOLDER_DEPTH} klasör iç içe olabilir.`, 'error');
      return null;
    }
    const prefix = parent ? parent + '/' : '';
    const existing = () => foldersOf(ws, this.emptyFolders[ws.key] ?? []);
    const answer = await askName({
      title: parent ? `Yeni klasör: ${parent}/` : 'Yeni klasör',
      label: 'Klasör adı',
      placeholder: isNotesWorkspace(ws) ? 'Dersler' : 'yardimcilar',
      hint: isNotesWorkspace(ws)
        ? 'Harf, rakam ve boşluk kullanılabilir. Boş klasör kaydedilmez; içine bir not ekleyin.'
        : 'Harf, rakam, _ ve - kullanılabilir. Boş klasör kaydedilmez; içine bir dosya ekleyin.',
      confirmText: 'Oluştur',
      validate: (name) => {
        name = name.trim();
        const error = validateFolderName(name, languageById(ws.languageId));
        if (error) return error;
        const path = (prefix + name).toLowerCase();
        return existing().some((f) => f.toLowerCase() === path) ? 'Bu adda bir klasör zaten var.' : null;
      },
    });
    if (!answer) return null;
    const path = prefix + answer.name.trim();
    this.emptyFolders[ws.key] = [...(this.emptyFolders[ws.key] ?? []), path];
    return path;
  }

  /** Klasörü yeniden adlandırır: içindeki tüm dosyaların yolu değişir. */
  async renameFolder(ws: Workspace, folder: string): Promise<string | null> {
    const parent = folderOf(folder);
    const prefix = parent ? parent + '/' : '';
    const others = () =>
      foldersOf(ws, this.emptyFolders[ws.key] ?? []).filter((f) => f !== folder && !f.startsWith(folder + '/'));
    const answer = await askName({
      title: 'Klasörü yeniden adlandır',
      label: 'Klasör adı',
      value: baseName(folder),
      confirmText: 'Kaydet',
      validate: (name) => {
        name = name.trim();
        const error = validateFolderName(name, languageById(ws.languageId));
        if (error) return error;
        const path = (prefix + name).toLowerCase();
        return others().some((f) => f.toLowerCase() === path) ? 'Bu adda bir klasör zaten var.' : null;
      },
    });
    if (!answer) return null;
    const target = prefix + answer.name.trim();
    if (target === folder) return null;
    const move = (path: string) =>
      path === folder ? target : path.startsWith(folder + '/') ? target + path.slice(folder.length) : path;
    for (const file of ws.files) file.name = move(file.name);
    ws.activeFile = move(ws.activeFile);
    const empty = this.emptyFolders[ws.key];
    if (empty) this.emptyFolders[ws.key] = empty.map(move);
    this.revision++;
    this.markDirty(ws);
    return target;
  }

  /** Klasörü ve içindeki tüm dosyaları siler. */
  async deleteFolder(ws: Workspace, folder: string): Promise<void> {
    const inside = ws.files.filter((f) => f.name.startsWith(folder + '/'));
    const empty = this.emptyFolders[ws.key] ?? [];
    if (isNotesWorkspace(ws) && inside.length && inside.length === ws.files.length) {
      notify('En az bir not olmalı; tüm notları içeren klasör silinemez.', 'error');
      return;
    }
    if (inside.length) {
      const ok = await askConfirm({
        title: 'Klasör silinsin mi?',
        message: `"${folder}" klasörü ve içindeki ${inside.length} dosya silinecek.`,
        confirmText: 'Sil',
        danger: true,
      });
      if (!ok) return;
    }
    ws.files = ws.files.filter((f) => !inside.includes(f));
    if (!findFile(ws, ws.activeFile)) ws.activeFile = fallbackFile(ws);
    this.emptyFolders[ws.key] = empty.filter((f) => f !== folder && !f.startsWith(folder + '/'));
    if (inside.length) {
      this.revision++;
      this.markDirty(ws);
    }
  }

  async renameFile(ws: Workspace, file: SourceFile): Promise<void> {
    const notes = isNotesWorkspace(ws);
    const answer = await askName({
      title: notes ? 'Notu yeniden adlandır' : 'Dosyayı yeniden adlandır',
      label: notes ? 'Not adı' : 'Dosya adı',
      value: displayName(ws, file.name),
      hint:
        'Başka bir klasöre taşımak için yolunu değiştirin (örn. ' +
        (notes ? 'Dersler/' : 'lib/') +
        displayName(ws, baseName(file.name)) +
        ').',
      confirmText: 'Kaydet',
      validate: (name) => this.fileNameError(ws, this.withExtension(ws, name), file),
    });
    if (!answer) return;
    const name = this.withExtension(ws, answer.name);
    if (name === file.name) return;
    if (ws.activeFile === file.name) ws.activeFile = name;
    file.name = name;
    this.pruneEmptyFolders(ws);
    this.markDirty(ws);
  }

  async deleteFile(ws: Workspace, file: SourceFile): Promise<void> {
    if (isNotesWorkspace(ws) && ws.files.length <= 1) {
      notify('En az bir not olmalı; son not silinemez.', 'error');
      return;
    }
    const ok = await askConfirm({
      title: isNotesWorkspace(ws) ? 'Not silinsin mi?' : 'Dosya silinsin mi?',
      message: `"${displayName(ws, file.name)}" silinecek.`,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok || !ws.files.includes(file)) return;
    ws.files.splice(ws.files.indexOf(file), 1);
    if (ws.activeFile === file.name) ws.activeFile = fallbackFile(ws);
    this.markDirty(ws);
  }

  /**
   * Bilgisayardan dosya yükleme: dosyalar tarayıcıda okunur ve açık workspace'e eklenir.
   * skipped: çağıran tarafın önceden ayıkladıkları (alt klasördeki dosyalar ...), aynı bildirimde gösterilir.
   */
  async upload(fileObjects: (File | { file: File; path: string })[], skipped: string[] = []): Promise<void> {
    const ws = this.active;
    if (!ws) return;
    const added: string[] = [];
    const errors: string[] = [...skipped];
    for (const item of fileObjects) {
      // Klasörden gelen dosyalar workspace'teki yoluyla (lib/util.py), diğerleri köke
      const file = item instanceof File ? item : item.file;
      let path = item instanceof File ? item.name : item.path;
      // Not workspace'ine yüklenen metin dosyaları (.md, .txt ...) not olur
      if (isNotesWorkspace(ws)) path = toNoteName(path);
      const existing = ws.files.find((f) => f.name.toLowerCase() === path.toLowerCase());
      let error = this.fileNameError(ws, path, existing ?? null);
      if (error) error = `"${path}": ${error}`;
      if (!error && existing && existing.name !== path)
        error = `"${path}": aynı adda (farklı harf büyüklüğüyle) bir dosya var.`;
      if (!error && file.size > MAX_TOTAL_BYTES) error = `"${path}" çok büyük (en fazla ${MAX_TOTAL_BYTES / 1024} KB).`;
      if (!error && !existing && ws.files.length >= MAX_FILES)
        error = `"${path}" eklenemedi: en fazla ${MAX_FILES} dosya olabilir.`;
      if (error) {
        errors.push(error);
        continue;
      }
      if (
        existing &&
        !(await askConfirm({
          title: 'Dosya zaten var',
          message: `"${path}" bu çalışma ortamında zaten var. Yüklenen dosya üzerine yazılsın mı?`,
          confirmText: 'Üzerine yaz',
        }))
      )
        continue;
      let text: string;
      try {
        text = await file.text();
      } catch {
        errors.push(`"${path}" okunamadı.`);
        continue;
      }
      if (text.includes('\u0000')) {
        errors.push(`"${path}" bir metin dosyası değil.`);
        continue;
      }
      text = text.replace(/^\uFEFF/, '');
      if (existing) existing.content = text;
      else ws.files.push({ name: path, content: text });
      added.push(path);
    }
    let message = '';
    if (added.length) {
      ws.activeFile = added[added.length - 1]!;
      this.pruneEmptyFolders(ws);
      this.revision++;
      this.markDirty(ws);
      message = added.length === 1 ? `"${displayName(ws, added[0]!)}" yüklendi.` : `${added.length} dosya yüklendi.`;
    }
    if (errors.length) notify((message ? message + ' ' : '') + 'Yüklenemeyenler: ' + errors.join(' '), 'error');
    else if (message) notify(message, 'success');
  }

  /** Zip'teki dosyalara bakarak dili tahmin eder: önce ana dosya adı (main.py, Main.java ...), sonra uzantılar. */
  private guessLanguage(names: string[]): number | undefined {
    const lower = names.map((n) => n.toLowerCase());
    let best: number | undefined;
    let bestCount = 0;
    for (const language of catalog.languages) {
      if (lower.includes(language.fileName.toLowerCase())) return language.id;
      const source = sourceExtension(language);
      const count = lower.filter((n) => extensionOf(n) === source).length;
      if (count > bestCount) {
        best = language.id;
        bestCount = count;
      }
    }
    return best ?? this.active?.languageId ?? catalog.languages[0]?.id;
  }

  /**
   * Zip'ten yeni workspace. entries: zip'teki dosyalar (ad + içerik baytları). Kurulmuş uygulamada "Birlikte aç" ile
   * gelen dosyalar da buradan geçer (options.title); tek kaynak dosya açıldıysa (options.singleAsMain) dilin ana
   * dosyası olur (hello.py -> main.py), böylece doğrudan çalıştırılabilir.
   */
  async importZip(
    zipName: string,
    entries: { name: string; bytes: Uint8Array }[],
    options: { title?: string; singleAsMain?: boolean } = {},
  ): Promise<void> {
    if (!this.canAddWorkspace()) return;
    // Klasörler ve macOS'un ek dosyaları atlanır; tüm dosyalar tek bir klasördeyse o klasör yok sayılır
    entries = entries.filter((e) => !e.name.endsWith('/') && !e.name.startsWith('__MACOSX/'));
    if (!entries.length) throw new Error("Zip'te dosya yok.");
    const first = entries[0]!.name.split('/');
    if (first.length > 1 && entries.every((e) => e.name.startsWith(first[0] + '/'))) {
      entries = entries.map((e) => ({ name: e.name.slice(first[0]!.length + 1), bytes: e.bytes }));
    }
    const answer = await askName({
      title: options.title ?? "Zip'ten çalışma ortamı oluştur",
      label: 'Ad',
      value: this.uniqueName(zipName.replace(/\.zip$/i, '') || 'Zip'),
      withLanguage: true,
      languageId: this.guessLanguage(entries.map((e) => e.name)),
      hint: `${entries.length} dosya bulundu. Dil, dosyalara bakılarak tahmin edildi; sonradan değiştirilemez.`,
      confirmText: 'Oluştur',
      validate: (name) => this.workspaceNameError(name, null),
    });
    const language = answer && languageById(answer.languageId);
    if (!answer || !language) return;
    const single = entries.length === 1 ? entries[0]! : null;
    if (options.singleAsMain && single && !isNotes(language) && extensionOf(single.name) === sourceExtension(language)) {
      entries = [{ name: language.fileName, bytes: single.bytes }];
    }
    const draft: Workspace = {
      key: '',
      id: null,
      uid: '',
      name: answer.name,
      languageId: language.id,
      activeFile: language.fileName,
      files: [],
      dirty: false,
      saving: false,
      error: null,
    };
    const skipped = this.decodeEntries(draft, entries);
    const error = this.finishDraft(draft, language);
    if (error) {
      notify(error + ' Çalışma ortamı oluşturulmadı.', 'error');
      return;
    }
    this.add(
      answer.name,
      language.id,
      draft.files,
      findFile(draft, language.fileName) ? language.fileName : draft.files[0]!.name,
    );
    const message = `"${answer.name}" ${draft.files.length} dosyayla oluşturuldu.`;
    if (skipped.length) notify(message + ' Alınmayanlar: ' + skipped.join(', '), 'error');
    else notify(message, 'success');
  }

  /** Zip / yedekteki dosyaları taslak workspace'e ekler; alınamayanları gerekçesiyle döndürür. */
  private decodeEntries(draft: Workspace, entries: { name: string; bytes: Uint8Array }[]): string[] {
    const skipped: string[] = [];
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const notes = isNotesWorkspace(draft);
    for (const original of entries) {
      const entry = notes ? { name: toNoteName(original.name), bytes: original.bytes } : original;
      let error = this.fileNameError(draft, entry.name, null);
      let text: string | null = null;
      if (!error) {
        try {
          text = decoder.decode(entry.bytes).replace(/^\uFEFF/, '');
        } catch {
          error = 'metin dosyası değil';
        }
        if (text !== null && text.includes('\u0000')) error = 'metin dosyası değil';
      }
      if (!error && draft.files.length >= MAX_FILES) error = 'dosya sayısı sınırı aşıldı';
      if (error || text === null) {
        skipped.push(`"${entry.name}" (${error})`);
        continue;
      }
      draft.files.push({ name: entry.name, content: text });
    }
    return skipped;
  }

  /** Ana dosya yoksa ekler, boyut sınırını denetler; sorun varsa hata metni döner. */
  private finishDraft(draft: Workspace, language: Language): string | null {
    if (isNotes(language)) {
      // Notlarda ana dosya yok; hiç not alınamadıysa boş bir not açılır
      if (!draft.files.length) draft.files.push({ name: language.fileName, content: '' });
    } else if (!findFile(draft, language.fileName)) {
      if (draft.files.length >= MAX_FILES) draft.files.pop();
      draft.files.unshift({ name: language.fileName, content: '' });
    }
    if (totalBytes(draft.files) > MAX_TOTAL_BYTES)
      return `Dosyaların toplamı ${MAX_TOTAL_BYTES / 1024} KB sınırını aşıyor.`;
    return null;
  }

  /** "Tüm workspace'leri yedekle" ile alınan zip'i geri yükler: her klasör yeni bir workspace olur. */
  async restoreBackup(manifest: BackupManifest, entries: { name: string; bytes: Uint8Array }[]): Promise<void> {
    const room = catalog.limits.maxWorkspaces - this.list.length;
    if (room <= 0) {
      this.canAddWorkspace();
      return;
    }
    const items = manifest.workspaces;
    const ok = await askConfirm({
      title: 'Yedek geri yüklensin mi?',
      message:
        `Yedekte ${items.length} çalışma ortamı var. ` +
        (room < items.length ? `Çalışma ortamı sınırı nedeniyle yalnızca ilk ${room} tanesi eklenecek. ` : '') +
        "Mevcut çalışma ortamlarına dokunulmaz; aynı adda olanlar yeni bir adla eklenir.",
      confirmText: 'Geri yükle',
    });
    if (!ok) return;
    let restored = 0;
    const problems: string[] = [];
    for (const item of items.slice(0, Math.max(0, catalog.limits.maxWorkspaces - this.list.length))) {
      const language =
        catalog.languages.find((l) => l.id === item.languageId && l.name === item.language) ??
        catalog.languages.find((l) => l.name === item.language) ??
        languageById(item.languageId);
      if (!language) {
        problems.push(`"${item.name}" (dil bulunamadı)`);
        continue;
      }
      const prefix = item.folder + '/';
      const draft: Workspace = {
        key: '',
        id: null,
        uid: '',
        name: item.name,
        languageId: language.id,
        activeFile: language.fileName,
        files: [],
        dirty: false,
        saving: false,
        error: null,
      };
      const own = entries
        .filter((e) => e.name.startsWith(prefix))
        .map((e) => ({ name: e.name.slice(prefix.length), bytes: e.bytes }));
      const skipped = this.decodeEntries(draft, own);
      const error = this.finishDraft(draft, language);
      if (error) {
        problems.push(`"${item.name}" (${error})`);
        continue;
      }
      if (skipped.length) problems.push(`"${item.name}" içinde ${skipped.join(', ')}`);
      const activeFile = findFile(draft, item.activeFile) ? item.activeFile : language.fileName;
      this.add(this.uniqueName(item.name || 'Çalışma ortamı'), language.id, draft.files, activeFile);
      restored++;
    }
    const message = `${restored} çalışma ortamı geri yüklendi.`;
    if (problems.length) notify(message + ' Sorunlar: ' + problems.join('; '), 'error');
    else notify(message, 'success');
  }

  /** Dil sayfasından gelince (/?dil=python): o dildeki son workspace seçilir, yoksa yeni bir tane açılır. */
  openLanguage(languageId: number): void {
    if (this.active?.languageId === languageId) return;
    const existing = this.list.findLast((w) => w.languageId === languageId);
    if (existing) {
      this.select(existing);
      return;
    }
    const language = languageById(languageId);
    if (!language || !this.canAddWorkspace()) return;
    this.add(this.uniqueName(language.name), language.id, starterFiles(language), language.fileName);
  }

  /** Dil kısayolundan tek tıkla Merhaba Dünya workspace'i açar. */
  createQuickLanguage(languageId: number): Workspace | null {
    const language = languageById(languageId);
    if (!language || !this.canAddWorkspace()) return null;
    return this.add(this.uniqueName(language.name), language.id, starterFiles(language), language.fileName);
  }

  /** Genel sohbette AI'ın önerdiği workspace'i oluşturur ve seçer. */
  createFromProposal(proposal: {
    name: string;
    languageId: number;
    mainFile: string;
    files: SourceFile[];
  }): Workspace | null {
    const language = languageById(proposal.languageId);
    if (!language || !this.canAddWorkspace()) return null;
    const files = copyFiles(proposal.files);
    ensureEntry({ languageId: language.id, files });
    const activeFile = files.some((f) => f.name === proposal.mainFile)
      ? proposal.mainFile
      : fallbackFile({ languageId: language.id, files });
    return this.add(this.uniqueName(proposal.name || language.name), language.id, files, activeFile);
  }

  /** Paylaşım sayfasından gelen kopya varsa yeni workspace olarak açılır; açıldıysa true döner. */
  private openSharedCopy(): boolean {
    const copy = takeSharedCopy();
    const language = copy && languageById(copy.languageId);
    if (!copy || !language || !this.canAddWorkspace()) return false;
    const files = copyFiles(copy.files);
    ensureEntry({ languageId: language.id, files });
    const activeFile =
      copy.activeFile && files.some((f) => f.name === copy.activeFile)
        ? copy.activeFile
        : fallbackFile({ languageId: language.id, files });
    const ws = this.add(this.uniqueName(copy.name), language.id, files, activeFile);
    notify(
      `"${ws.name}" kopyası açıldı. Çalıştırmak için Ctrl+Enter; değişiklikler kendi çalışma ortamına kaydedilir.`,
      'success',
    );
    return true;
  }

  // ------------------------------------------------------------------
  // AI Chat için: önerilen değişiklikleri uygula / geri al
  // ------------------------------------------------------------------

  /**
   * changes = [{ name, content, status: added|modified|deleted }]. Önceki hâli döndürür (Geri al için);
   * workspace silindiyse null. Kurallar sunucuda kontrol edildi; kaydederken ve çalıştırırken yine kontrol edilir.
   */
  applyChanges(
    key: string,
    changes: { name: string; content: string; status: 'added' | 'modified' | 'deleted' }[],
  ): { files: SourceFile[]; activeFile: string } | null {
    const ws = this.byKey(key);
    if (!ws) return null;
    const snapshot = { files: copyFiles(ws.files), activeFile: ws.activeFile };
    const entry = entryName(ws);
    let opened: string | null = null;
    for (const change of changes) {
      const file = findFile(ws, change.name);
      if (change.status === 'deleted') {
        if (file && file.name !== entry) ws.files.splice(ws.files.indexOf(file), 1);
        continue;
      }
      if (file) file.content = change.content;
      else ws.files.push({ name: change.name, content: change.content });
      // Açık dosya değiştiyse o açık kalsın; değilse ilk değişen dosya açılsın
      if (change.name === snapshot.activeFile || opened === null) opened = change.name;
    }
    if (opened !== null) ws.activeFile = opened;
    ensureEntry(ws);
    if (!findFile(ws, ws.activeFile)) ws.activeFile = fallbackFile(ws);
    this.showChanged(ws);
    return snapshot;
  }

  restoreFiles(key: string, snapshot: { files: SourceFile[]; activeFile: string }): boolean {
    const ws = this.byKey(key);
    if (!ws) return false;
    ws.files = copyFiles(snapshot.files);
    ws.activeFile = findFile(ws, snapshot.activeFile) ? snapshot.activeFile : fallbackFile(ws);
    this.showChanged(ws);
    return true;
  }

  private showChanged(ws: Workspace): void {
    if (ws.key !== this.activeKey) this.select(ws);
    this.revision++;
    this.markDirty(ws);
  }

  /** AI Chat için: giriş yapılmışsa workspace'i hemen kaydeder ve sunucudaki id'sini verir. */
  async ensureSaved(key: string): Promise<number | null> {
    const ws = this.byKey(key);
    if (!this.user || !ws) return null;
    if (ws.id && !ws.dirty && !ws.saving) return ws.id;
    if (!this.cloudReady) return ws.id;
    await (this.savePromises.get(ws.key) ?? this.saveCloud(ws));
    if (ws.error) throw new Error('Çalışma ortamı kaydedilemedi: ' + ws.error);
    return ws.id;
  }

  // ------------------------------------------------------------------
  // Başlangıç
  // ------------------------------------------------------------------

  async start(
    user: SessionUser | null,
    onGuestImported?: (items: { uid: string; id: number }[]) => Promise<number>,
  ): Promise<{ openedShared: boolean }> {
    this.user = user;
    if (!user) {
      this.list = this.loadGuest();
      if (this.list.length) {
        this.select(this.restoreActive());
        this.setSaveStatus('Bu tarayıcıdan yüklendi', 'ok');
      }
      const openedShared = this.openSharedCopy();
      this.loaded = true;
      return { openedShared };
    }
    this.setSaveStatus("Çalışma ortamları yükleniyor…", 'pending');
    try {
      const result = await api.get<{ workspaces: Omit<Workspace, 'key' | 'uid' | 'dirty' | 'saving' | 'error'>[] }>(
        '/api/workspaces',
      );
      this.list = result.workspaces.map((w) => ({
        ...w,
        key: newKey(),
        uid: newKey(),
        dirty: false,
        saving: false,
        error: null,
      }));
    } catch (error) {
      // Liste alınamadıysa kaydetme yapılmaz (aynı workspace'ler ikinci kez oluşmasın)
      notify(`Çalışma ortamları yüklenemedi: ${errorText(error)} Sayfayı yenileyin.`, 'error');
      this.setSaveStatus('Bulut bağlantısı yok; değişiklikler kaydedilmiyor', 'error');
      const language = catalog.languages[0];
      if (language) {
        this.list = [
          {
            key: newKey(),
            id: null,
            uid: newKey(),
            name: 'Geçici',
            languageId: language.id,
            activeFile: language.fileName,
            files: starterFiles(language),
            dirty: false,
            saving: false,
            error: null,
          },
        ];
        this.select(this.list[0]!);
      }
      this.loaded = true;
      return { openedShared: false };
    }
    this.cloudReady = true;
    // Giriş yapmadan önce bu tarayıcıda oluşturulan workspace'ler hesaba aktarılır.
    // Hiç değiştirilmemiş başlangıç workspace'i (tek dosya, örnek kod aynen) aktarılmaz.
    const guest = this.loadGuest().filter((ws) => {
      const language = languageById(ws.languageId);
      const untouched =
        ws.files.length === 1 && language && ws.files[0]!.content === starterFiles(language)[0]!.content;
      return !untouched;
    });
    const room = catalog.limits.maxWorkspaces - this.list.length;
    const imported = guest.slice(0, Math.max(0, room));
    for (const ws of imported) {
      ws.name = this.uniqueName(ws.name);
      ws.dirty = true;
      this.list.push(ws);
    }
    if (this.list.length) this.select(this.restoreActive());
    const openedShared = this.openSharedCopy();
    this.loaded = true;
    if (imported.length) {
      const keys = new Set(imported.map((w) => w.key));
      const reactive = this.list.filter((w) => keys.has(w.key));
      await Promise.all(reactive.map((ws) => this.saveCloud(ws)));
      const failed = reactive.find((ws) => ws.error);
      if (failed) {
        notify("Bu tarayıcıdaki çalışma ortamlarınızın bir kısmı hesabınıza aktarılamadı: " + failed.error, 'error');
        return { openedShared };
      }
      storage.remove(GUEST_KEY);
      const migratedChats = onGuestImported
        ? await onGuestImported(
            reactive
              .filter((ws): ws is Workspace & { id: number } => ws.id !== null)
              .map((ws) => ({ uid: ws.uid, id: ws.id })),
          )
        : 0;
      const skipped = guest.length - imported.length;
      const chatText = migratedChats > 0 ? ` ve ${migratedChats} AI sohbeti` : '';
      notify(
        `Bu tarayıcıdaki ${imported.length} çalışma ortamı${chatText} hesabınıza aktarıldı.` +
          (skipped > 0 ? ` Sınır nedeniyle ${skipped} tanesi aktarılamadı ve tarayıcıda kaldı.` : ''),
        'success',
      );
    } else {
      await this.flushCloud();
    }
    this.updateSaveStatus();
    return { openedShared };
  }
}

export const workspaces = new WorkspaceStore();
