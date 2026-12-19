// SQL çalışma ortamlarının kalıcı veritabanları (SQLite dosyası, en fazla MAX_DATABASE_BYTES).
// Üyede sunucuda (/api/workspaces/:id/database), misafirde bu tarayıcının IndexedDB'sinde durur. Çalıştırırken
// terminal veritabanını sunucuya gönderir, değiştiyse yenisini alır ve buraya yazar.
import { MAX_DATABASE_BYTES, SQLITE_HEADER } from '@oc/shared';
import { api, errorText } from '../api.ts';
import { downloadName, notify, saveBlob } from './ui.svelte.ts';
import { workspaces, type Workspace } from './workspaces.svelte.ts';

/** Sitede hazır duran örnek veritabanları (static/samples/<ad>.db) ve görünen adları. */
export const SAMPLE_DATABASES: Record<string, string> = { northwind: 'Northwind' };

const DB_NAME = 'oc-databases';
const STORE = 'databases';

let idb: Promise<IDBDatabase> | null = null;

function openIdb(): Promise<IDBDatabase> {
  idb ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      idb = null;
      reject(request.error ?? new Error('IndexedDB açılamadı.'));
    };
  });
  return idb;
}

async function idbRequest<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB hatası.'));
  });
}

export function toBase64(data: Uint8Array): string {
  let text = '';
  for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
  return data;
}

/** Dosyanın geçerli bir SQLite veritabanı olup olmadığını kontrol eder. Sorun yoksa null. */
export function databaseFileError(data: Uint8Array): string | null {
  if (data.length > MAX_DATABASE_BYTES) return `Veritabanı en fazla ${MAX_DATABASE_BYTES / 1024 / 1024} MB olabilir.`;
  const header = String.fromCharCode(...data.subarray(0, 16));
  return header === SQLITE_HEADER ? null : 'Bu dosya bir SQLite veritabanı değil (.db, .sqlite).';
}

/** Hazır örnek veritabanını indirir. Ulaşılamazsa kullanıcıya bildirilir ve null döner. */
export async function fetchSample(sample: string): Promise<Uint8Array | null> {
  const title = SAMPLE_DATABASES[sample] ?? sample;
  try {
    const response = await fetch(`/samples/${sample}.db`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    const problem = databaseFileError(data);
    if (problem) throw new Error(problem);
    return data;
  } catch (error) {
    notify(`${title} veritabanı yüklenemedi (${errorText(error)}). Dosya menüsünden yeniden deneyebilirsiniz.`, 'error');
    return null;
  }
}

class DatabaseStore {
  /** Veritabanı boyutları (bayt), çalışma ortamı anahtarına göre; durum çubuğu için. */
  sizes = $state<Record<string, number>>({});
  /** Bu sayfada okunmuş veritabanları (anahtar: çalışma ortamının sayfadaki key'i). */
  private cache = new Map<string, Uint8Array | null>();

  /** Misafirin veritabanının IndexedDB anahtarı (çalışma ortamının kalıcı kimliği). */
  private guestKey(ws: Workspace): string {
    return 'g-' + ws.uid;
  }

  private remember(ws: Workspace, data: Uint8Array | null): void {
    this.cache.set(ws.key, data);
    this.sizes[ws.key] = data?.length ?? 0;
  }

  /** Çalışma ortamının veritabanı; hiç oluşturulmadıysa null. */
  async load(ws: Workspace): Promise<Uint8Array | null> {
    if (this.cache.has(ws.key)) return this.cache.get(ws.key)!;
    let data: Uint8Array | null = null;
    if (workspaces.user) {
      const id = await workspaces.ensureSaved(ws.key);
      if (id) {
        const result = await api.get<{ data: string | null }>(`/api/workspaces/${id}/database`);
        data = result.data ? fromBase64(result.data) : null;
      }
    } else {
      const stored = await idbRequest<unknown>('readonly', (s) => s.get(this.guestKey(ws))).catch(() => null);
      data = stored instanceof Uint8Array ? stored : null;
    }
    this.remember(ws, data);
    return data;
  }

  /** Veritabanını saklar; null sıfırlar. Hata olursa kullanıcıya bildirilir ve false döner. */
  async save(ws: Workspace, data: Uint8Array | null): Promise<boolean> {
    this.remember(ws, data);
    try {
      if (workspaces.user) {
        const id = await workspaces.ensureSaved(ws.key);
        if (!id) throw new Error('Çalışma ortamı henüz kaydedilmedi.');
        if (data) await api.put(`/api/workspaces/${id}/database`, { data: toBase64(data) });
        else await api.delete(`/api/workspaces/${id}/database`);
      } else if (data) {
        await idbRequest('readwrite', (s) => s.put(data, this.guestKey(ws)));
      } else {
        await idbRequest('readwrite', (s) => s.delete(this.guestKey(ws)));
      }
      return true;
    } catch (error) {
      notify('Veritabanı kaydedilemedi: ' + errorText(error), 'error');
      return false;
    }
  }

  /** Çalışma ortamı silindi: misafirin veritabanı da silinir (sunucuda zaten birlikte silinir). */
  forget(ws: Workspace): void {
    this.cache.delete(ws.key);
    delete this.sizes[ws.key];
    if (!workspaces.user) void idbRequest('readwrite', (s) => s.delete(this.guestKey(ws))).catch(() => undefined);
  }

  /** Kopyalanan çalışma ortamı veritabanını da alır. */
  async copy(from: Workspace, to: Workspace): Promise<void> {
    const data = await this.load(from).catch(() => null);
    if (data) await this.save(to, data);
  }

  /** Misafirken oluşturulan veritabanları, çalışma ortamları hesaba aktarılınca sunucuya taşınır. */
  async migrateGuest(items: { uid: string; id: number }[]): Promise<void> {
    for (const { uid, id } of items) {
      const stored = await idbRequest<unknown>('readonly', (s) => s.get('g-' + uid)).catch(() => null);
      if (!(stored instanceof Uint8Array)) continue;
      try {
        await api.put(`/api/workspaces/${id}/database`, { data: toBase64(stored) });
        await idbRequest('readwrite', (s) => s.delete('g-' + uid));
      } catch (error) {
        notify('Bir veritabanı hesaba aktarılamadı: ' + errorText(error), 'error');
      }
    }
  }

  // ------------------------------------------------------------------
  // Dosya menüsü
  // ------------------------------------------------------------------

  async download(ws: Workspace): Promise<void> {
    const data = await this.load(ws).catch((error: unknown) => {
      notify('Veritabanı okunamadı: ' + errorText(error), 'error');
      return undefined;
    });
    if (data === undefined) return;
    if (!data) {
      notify('Veritabanı henüz boş: önce tablo oluşturan bir .sql dosyası çalıştırın.', 'info');
      return;
    }
    saveBlob(new Blob([data.slice()], { type: 'application/vnd.sqlite3' }), downloadName(ws.name) + '.db');
  }

  async upload(ws: Workspace, file: File): Promise<void> {
    if (file.size > MAX_DATABASE_BYTES) {
      notify(`Veritabanı en fazla ${MAX_DATABASE_BYTES / 1024 / 1024} MB olabilir.`, 'error');
      return;
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const error = databaseFileError(data);
    if (error) {
      notify(error, 'error');
      return;
    }
    if (await this.save(ws, data))
      notify(`"${file.name}" bu çalışma ortamının veritabanı oldu (${formatBytes(data.length)}).`, 'success');
  }

  /** Hazır örnek veritabanını çalışma ortamının veritabanı yapar (Dosya menüsü). */
  async installSample(ws: Workspace, sample: string): Promise<void> {
    const data = await fetchSample(sample);
    if (data && (await this.save(ws, data)))
      notify(
        `${SAMPLE_DATABASES[sample] ?? sample} bu çalışma ortamının veritabanı oldu (${formatBytes(data.length)}).`,
        'success',
      );
  }

  async reset(ws: Workspace): Promise<void> {
    if (await this.save(ws, null)) notify('Veritabanı sıfırlandı: tüm tablolar silindi.', 'success');
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export const databases = new DatabaseStore();
