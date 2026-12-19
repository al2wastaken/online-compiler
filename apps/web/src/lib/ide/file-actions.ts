// Dosya menüsünün işlemleri: yükleme (dosya, klasör, sürükle-bırak), indirme (dosya, zip), zip'ten workspace,
// tüm workspace'lerin yedeği ve yedekten geri yükleme. Hepsi tarayıcıda çalışır; sunucuya yalnızca workspace
// kaydı gider.
import { strToU8, unzipSync, zipSync } from 'fflate';
import { languageById } from './catalog.svelte.ts';
import { build as buildProjectFiles } from './project-files.js';
import { downloadName, notify, saveBlob } from './ui.svelte.ts';
import { BACKUP_MANIFEST, entryName, findFile, workspaces, type BackupManifest } from './workspaces.svelte.ts';

const MAX_ZIP_BYTES = 5 * 1024 * 1024;

/** Editörde açık dosyayı indirir. */
export function downloadActiveFile(): void {
  const ws = workspaces.active;
  const file = ws && findFile(ws, ws.activeFile);
  if (!file) return;
  saveBlob(new Blob([file.content], { type: 'text/plain;charset=utf-8' }), file.name);
}

/** Açık workspace'in tüm dosyaları .zip olarak; dile göre requirements.txt, pom.xml, Makefile, README.md ... eklenir. */
export function downloadWorkspaceZip(): void {
  const ws = workspaces.active;
  if (!ws) return;
  const files = buildProjectFiles({ name: ws.name, mainFile: entryName(ws), files: ws.files });
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) entries[file.name] = strToU8(file.content);
  const data = zipSync(entries, { level: 6 });
  saveBlob(new Blob([data.slice()], { type: 'application/zip' }), downloadName(ws.name) + '.zip');
}

/**
 * Tüm workspace'ler tek zip'te: her workspace bir klasör, kökte hangi klasörün hangi workspace olduğunu yazan
 * açıklama dosyası. Aynı zip "Zip'ten aç" ile geri yüklenir.
 */
export function downloadBackup(): void {
  if (!workspaces.list.length) {
    notify('Yedeklenecek workspace yok.', 'info');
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
  notify(`${workspaces.list.length} workspace yedeklendi.`, 'success');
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

/** Klasör yükleme (input webkitdirectory): klasörün kendi dosyaları alınır, alt klasörler atlanır. */
export function uploadFolder(files: File[]): void {
  const direct: File[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (path.split('/').length > 2) skipped.push(`"${path}": alt klasördeki dosyalar henüz desteklenmiyor.`);
    else direct.push(file);
  }
  if (!direct.length && !skipped.length) {
    notify('Klasör boş.', 'info');
    return;
  }
  void workspaces.upload(direct, skipped);
}

/** Dosyalar paneline bırakılanlar: klasörler atlanır, dosyalar yüklenir. */
export function uploadDropped(data: DataTransfer): void {
  const files: File[] = [];
  const skipped: string[] = [];
  const items = [...data.items].filter((item) => item.kind === 'file');
  for (const item of items) {
    const file = item.getAsFile();
    if (!file) continue;
    if (item.webkitGetAsEntry?.()?.isDirectory)
      skipped.push(`"${file.name}": klasör bırakılamaz; Dosya menüsündeki "Klasör yükle"yi kullanın.`);
    else files.push(file);
  }
  if (files.length || skipped.length) void workspaces.upload(files, skipped);
}
