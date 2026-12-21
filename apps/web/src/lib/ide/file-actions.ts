// Dosya menüsünün işlemleri: yükleme (dosya, klasör, sürükle-bırak), indirme (dosya, zip), zip'ten workspace,
// tüm workspace'lerin yedeği ve yedekten geri yükleme. Hepsi tarayıcıda çalışır; sunucuya yalnızca workspace
// kaydı gider.
import { baseName } from '@oc/shared';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { languageById } from './catalog.svelte.ts';
import { databases } from './databases.svelte.ts';
import { build as buildProjectFiles } from './project-files.js';
import { downloadName, notify, saveBlob } from './ui.svelte.ts';
import { BACKUP_MANIFEST, entryName, findFile, workspaces, type BackupManifest } from './workspaces.svelte.ts';

const MAX_ZIP_BYTES = 5 * 1024 * 1024;

/** Editörde açık dosyayı indirir. */
export function downloadActiveFile(): void {
  const ws = workspaces.active;
  const file = ws && findFile(ws, ws.activeFile);
  if (!file) return;
  saveBlob(new Blob([file.content], { type: 'text/plain;charset=utf-8' }), baseName(file.name));
}

/**
 * Açık workspace'in tüm dosyaları .zip olarak; dile göre requirements.txt, pom.xml, Makefile, README.md ... eklenir.
 * SQL çalışma ortamında veritabanı da veritabani.db olarak konur.
 */
export async function downloadWorkspaceZip(): Promise<void> {
  const ws = workspaces.active;
  if (!ws) return;
  const language = languageById(ws.languageId);
  const database = language?.kind === 'sql' ? await databases.load(ws).catch(() => null) : null;
  const files = buildProjectFiles({
    name: ws.name,
    mainFile: entryName(ws),
    files: ws.files,
    sqlDialect: language?.sqlDialect ?? null,
    hasDatabase: !!database,
  });
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) entries[file.name] = strToU8(file.content);
  if (database) entries['veritabani.db'] = database;
  const data = zipSync(entries, { level: 6 });
  saveBlob(new Blob([data.slice()], { type: 'application/zip' }), downloadName(ws.name) + '.zip');
}

/**
 * Tüm workspace'ler tek zip'te: her workspace bir klasör, kökte hangi klasörün hangi workspace olduğunu yazan
 * açıklama dosyası. Aynı zip "Zip'ten aç" ile geri yüklenir.
 */
export function downloadBackup(): void {
  if (!workspaces.list.length) {
    notify('Yedeklenecek çalışma ortamı yok.', 'info');
    return;
  }
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  const manifest: BackupManifest = {
    app: 'online-compiler',
    version: 1,
    createdAt: new Date().toISOString(),
    workspaces: [],
  };
  for (const ws of workspaces.list) {
    // Klasör adı workspace adından; indirme adına çevrilince çakışırsa sonuna numara eklenir
    const base = downloadName(ws.name);
    let folder = base;
    for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${base} (${n})`;
    used.add(folder.toLowerCase());
    for (const file of ws.files) entries[`${folder}/${file.name}`] = strToU8(file.content);
    manifest.workspaces.push({
      folder,
      name: ws.name,
      language: languageById(ws.languageId)?.name ?? '',
      languageId: ws.languageId,
      activeFile: ws.activeFile,
    });
  }
  entries[BACKUP_MANIFEST] = strToU8(JSON.stringify(manifest, null, 2));
  const data = zipSync(entries, { level: 6 });
  const day = new Date().toLocaleDateString('sv'); // YYYY-MM-DD
  saveBlob(new Blob([data.slice()], { type: 'application/zip' }), `online-compiler-yedek-${day}.zip`);
  notify(`${workspaces.list.length} çalışma ortamı yedeklendi.`, 'success');
}

function readManifest(entries: { name: string; bytes: Uint8Array }[]): BackupManifest | null {
  const entry = entries.find((e) => e.name === BACKUP_MANIFEST);
  if (!entry) return null;
  try {
    const value = JSON.parse(new TextDecoder().decode(entry.bytes)) as BackupManifest;
    const valid =
      value?.app === 'online-compiler' &&
      Array.isArray(value.workspaces) &&
      value.workspaces.every(
        (w) =>
          typeof w?.folder === 'string' &&
          w.folder &&
          !w.folder.includes('/') &&
          typeof w.name === 'string' &&
          typeof w.language === 'string' &&
          typeof w.languageId === 'number' &&
          typeof w.activeFile === 'string',
      );
    return valid ? value : null;
  } catch {
    return null;
  }
}

/** Zip'ten yeni workspace; zip bir yedekse içindeki tüm workspace'ler geri yüklenir. */
export async function importZipFile(file: File): Promise<void> {
  if (file.size > MAX_ZIP_BYTES) {
    notify(`"${file.name}" çok büyük (zip en fazla ${MAX_ZIP_BYTES / 1024 / 1024} MB olabilir).`, 'error');
    return;
  }
  try {
    const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const entries = Object.entries(unzipped).map(([name, bytes]) => ({ name, bytes }));
    const manifest = readManifest(entries);
    if (manifest) await workspaces.restoreBackup(manifest, entries);
    else await workspaces.importZip(file.name, entries);
  } catch (error) {
    notify(`"${file.name}" açılamadı: ${error instanceof Error ? error.message : 'bozuk zip'}`, 'error');
  }
}

/**
 * Kurulmuş uygulamada Windows'tan "Birlikte aç" ile gelen dosyalar (lib/pwa.ts): her .zip "Zip'ten aç" gibi açılır;
 * kaynak dosyalar birlikte tek bir yeni çalışma ortamı olur (dil dosyalardan tahmin edilir, ad sorulur).
 */
export async function openLaunchedFiles(files: File[]): Promise<void> {
  const isZip = (file: File) => file.name.toLowerCase().endsWith('.zip');
  for (const zip of files.filter(isZip)) await importZipFile(zip);
  const sources = files.filter((file) => !isZip(file));
  if (!sources.length) return;
  const total = sources.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_ZIP_BYTES) {
    notify(`Açılan dosyalar çok büyük (toplam en fazla ${MAX_ZIP_BYTES / 1024 / 1024} MB).`, 'error');
    return;
  }
  try {
    const entries = await Promise.all(
      sources.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
    );
    const first = sources[0]!.name;
    await workspaces.importZip(first.includes('.') ? first.slice(0, first.lastIndexOf('.')) : first, entries, {
      title: 'Dosyadan çalışma ortamı oluştur',
      singleAsMain: true,
    });
  } catch (error) {
    notify(`Dosyalar açılamadı: ${error instanceof Error ? error.message : 'okunamadı'}`, 'error');
  }
}

/** Klasör yükleme (input webkitdirectory): seçilen klasör, içindekilerle birlikte workspace'e klasör olarak eklenir. */
export function uploadFolder(files: File[], target = ''): void {
  if (!files.length) {
    notify('Klasör boş.', 'info');
    return;
  }
  const prefix = target ? target + '/' : '';
  void workspaces.upload(files.map((file) => ({ file, path: prefix + (file.webkitRelativePath || file.name) })));
}

/** Sürükle-bırak girdisindeki dosyaları (klasörlerin içi dahil) yollarıyla toplar. */
async function collectEntry(entry: FileSystemEntry, path: string, out: { file: File; path: string }[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ file, path });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries her çağrıda bir parti döndürür; boş parti gelene kadar okunur
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    for (const child of batch) await collectEntry(child, `${path}/${child.name}`, out);
    if (out.length > 200) break; // sınır zaten 20 dosya; dev klasörde boşuna beklenmesin
  }
}

/** Dosyalar paneline bırakılanlar: dosyalar ve klasörler (içleriyle) target klasörüne ("" = kök) yüklenir. */
export async function uploadDropped(data: DataTransfer, target = ''): Promise<void> {
  const prefix = target ? target + '/' : '';
  // Girdiler bırakma olayı sırasında alınmalı; await'ten sonra DataTransfer boşalır
  const entries = [...data.items]
    .filter((item) => item.kind === 'file')
    .map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }));
  const items: { file: File; path: string }[] = [];
  const skipped: string[] = [];
  for (const { entry, file } of entries) {
    try {
      if (entry) await collectEntry(entry, prefix + entry.name, items);
      else if (file) items.push({ file, path: prefix + file.name });
    } catch {
      skipped.push(`"${entry?.name ?? file?.name ?? '?'}" okunamadı.`);
    }
  }
  if (items.length || skipped.length) await workspaces.upload(items, skipped);
}
