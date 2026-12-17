import {
  MAX_TOTAL_BYTES,
  validateFileName,
  validateWorkspace,
  type LanguageRulesInfo,
  type SourceFile,
} from '@oc/shared';
import tar from 'tar-stream';
import type { WrittenFile } from './types';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function normalizeNewLines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * Workspace dosyalarını (ve varsa toplu çalıştırmanın stdin'ini) konteynere kopyalanacak tar arşivine çevirir.
 * Yollar köke görelidir: code/<ad> ve tmp/.oc-stdin. Adlar daha önce beyaz listeden geçmiştir (klasör, ".." yok).
 */
export async function buildSetupArchive(files: readonly SourceFile[], stdin: string | null): Promise<Buffer> {
  const pack = tar.pack();
  const done = collect(pack);
  const add = (name: string, content: string) =>
    new Promise<void>((resolve, reject) => {
      pack.entry({ name, mode: 0o644, type: 'file' }, Buffer.from(content, 'utf8'), (error) =>
        error ? reject(error) : resolve(),
      );
    });
  for (const file of files) await add(`code/${file.name}`, normalizeNewLines(file.content));
  if (stdin !== null) await add('tmp/.oc-stdin', normalizeNewLines(stdin));
  pack.finalize();
  return done;
}

async function collect(stream: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/**
 * Konteynerden gelen /out arşivinden figure_1.png, figure_2.png ... dosyalarını sırayla okur.
 * Yalnızca normal dosyalar (bağlantı değil), boyut sınırı içinde ve PNG imzası taşıyanlar alınır.
 */
export async function readFigures(
  archive: Buffer,
  maxImages: number,
  maxImageBytes: number,
): Promise<{ images: string[]; warnings: string[] }> {
  const found = new Map<string, Buffer | 'too-big'>();
  const extract = tar.extract();
  await new Promise<void>((resolve, reject) => {
    extract.on('entry', (header, stream, next) => {
      const name = header.name.replace(/^\.\//, '');
      const wanted = header.type === 'file' && /^figure_\d+\.png$/.test(name);
      if (!wanted || (header.size ?? 0) > maxImageBytes) {
        if (wanted) found.set(name, 'too-big');
        stream.resume();
        stream.on('end', next);
        return;
      }
      collect(stream).then((data) => {
        found.set(name, data);
        next();
      }, reject);
    });
    extract.on('finish', resolve);
    extract.on('error', reject);
    extract.end(archive);
  });

  const images: string[] = [];
  const warnings: string[] = [];
  for (let i = 1; i <= maxImages; i++) {
    const name = `figure_${i}.png`;
    const data = found.get(name);
    if (data === undefined) break;
    if (data === 'too-big') {
      warnings.push(`${name} çok büyük olduğu için gösterilmedi.`);
      continue;
    }
    if (data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) images.push(data.toString('base64'));
  }
  return { images, warnings };
}

const MAX_LISTED_WARNINGS = 5;

/**
 * Program bittikten sonra /code'dan alınan arşivi workspace'in önceki dosyalarıyla karşılaştırır: yeni, değişmiş ve
 * silinmiş dosyaları bulur. Workspace kuralları (dosya adı, uzantı, sayı, toplam boyut) sunucuda yeniden uygulanır;
 * yalnızca köke yazılmış, UTF-8 metin olan normal dosyalar alınır. Bağlantılar (symlink), klasörler ve ikili dosyalar
 * atlanır ve nedeni uyarı olarak döner.
 */
export async function readWrittenFiles(
  archive: Buffer,
  language: LanguageRulesInfo,
  original: readonly SourceFile[],
): Promise<{ files: WrittenFile[]; warnings: string[] }> {
  const found = new Map<string, string>();
  const skipped: string[] = [];
  let skippedFolders = false;
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const extract = tar.extract();
  await new Promise<void>((resolve, reject) => {
    extract.on('entry', (header, stream, next) => {
      const skip = (reason?: string) => {
        if (reason) skipped.push(reason);
        stream.resume();
        stream.on('end', next);
      };
      const name = header.name.replace(/^\.\//, '').replace(/\/$/, '');
      if (!name || name === '.') return skip();
      if (name.includes('/') || header.type === 'directory') {
        skippedFolders = true;
        return skip();
      }
      if (header.type !== 'file') return skip(`"${name}" normal bir dosya olmadığı için alınmadı.`);
      if ((header.size ?? 0) > MAX_TOTAL_BYTES) {
        return skip(`"${name}" çok büyük (${Math.ceil((header.size ?? 0) / 1024)} KB) olduğu için alınmadı.`);
      }
      collect(stream).then((data) => {
        let text: string | null;
        try {
          text = decoder.decode(data);
        } catch {
          text = null;
        }
        if (text === null || text.includes('\0')) skipped.push(`"${name}" metin dosyası olmadığı için alınmadı.`);
        else found.set(name, normalizeNewLines(text));
        next();
      }, reject);
    });
    extract.on('finish', resolve);
    extract.on('error', reject);
    extract.end(archive);
  });

  const before = new Map(original.map((f) => [f.name, f.content]));
  const lowerNames = new Set(original.map((f) => f.name.toLowerCase()));
  const files: WrittenFile[] = [];
  for (const [name, content] of [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const old = before.get(name);
    if (old !== undefined) {
      if (old !== content) files.push({ name, status: 'modified', content, before: old });
      continue;
    }
    const nameError = validateFileName(language, name);
    if (nameError) {
      skipped.push(nameError);
      continue;
    }
    if (lowerNames.has(name.toLowerCase())) {
      skipped.push(`"${name}" aynı adda (büyük/küçük harf farkıyla) bir dosya olduğu için alınmadı.`);
      continue;
    }
    lowerNames.add(name.toLowerCase());
    files.push({ name, status: 'added', content, before: null });
  }
  for (const file of original) {
    // Ana dosya silinemez (program ondan başlar)
    if (!found.has(file.name) && file.name !== language.fileName) {
      files.push({ name: file.name, status: 'deleted', content: '', before: file.content });
    }
  }

  const warnings: string[] = [];
  if (skippedFolders) warnings.push('Program klasör oluşturdu; klasörler ve içindekiler workspace\'e alınmaz.');
  warnings.push(...skipped.slice(0, MAX_LISTED_WARNINGS));
  if (skipped.length > MAX_LISTED_WARNINGS) warnings.push(`… ve ${skipped.length - MAX_LISTED_WARNINGS} dosya daha alınmadı.`);
  if (files.length === 0) return { files, warnings };

  // Değişikliklerden sonraki workspace de kurallara uymalı (dosya sayısı, toplam boyut)
  const merged = new Map(original.map((f) => [f.name, f.content]));
  for (const file of files) {
    if (file.status === 'deleted') merged.delete(file.name);
    else merged.set(file.name, file.content);
  }
  const error = validateWorkspace(
    language,
    [...merged].map(([name, content]) => ({ name, content })),
  );
  if (error) {
    warnings.push(`Programın yazdığı dosyalar workspace'e alınamıyor: ${error}`);
    return { files: [], warnings };
  }
  return { files, warnings };
}
