import type { SourceFile } from '@oc/shared';
import tar from 'tar-stream';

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
