import { describe, expect, it } from 'vitest';
import tar from 'tar-stream';
import { buildSetupArchive, readFigures, readWrittenFiles } from '../src/runner/archive';
import { base64Chunks, buildCommand } from '../src/runner/command';
import { LimitedOutput } from '../src/runner/limited-output';
import { Semaphore } from '../src/runner/semaphore';

describe('buildCommand', () => {
  it('{kaynaklar} her dosya ayrı argüman olur, kabuk yok', () => {
    expect(buildCommand('gcc  -O2 -o /build/main {kaynaklar} -lm', ['/code/main.c', '/code/a.c'])).toEqual([
      'gcc',
      '-O2',
      '-o',
      '/build/main',
      '/code/main.c',
      '/code/a.c',
      '-lm',
    ]);
  });

  it('{dosya} çalıştırılacak .sql dosyası olur', () => {
    expect(buildCommand('python3 -I /opt/oc-sql/run.py mysql /tmp/oc.db {dosya}', [], '/code/sorgu.sql')).toEqual([
      'python3',
      '-I',
      '/opt/oc-sql/run.py',
      'mysql',
      '/tmp/oc.db',
      '/code/sorgu.sql',
    ]);
  });

  it('base64 parçaları birleşince aynı veriyi verir', () => {
    const data = Buffer.alloc(200_000, 7);
    const chunks = base64Chunks(data, 65_536);
    expect(chunks.length).toBeGreaterThan(1);
    expect(Buffer.from(chunks.join(''), 'base64').equals(data)).toBe(true);
  });
});

describe('LimitedOutput', () => {
  it('sınırı aşan kısmı atar ve bölünmüş UTF-8 karakterleri birleştirir', () => {
    const parts: string[] = [];
    const out = new LimitedOutput(5, (t) => parts.push(t));
    const bytes = Buffer.from('ğüş', 'utf8'); // 6 bayt
    out.push(bytes.subarray(0, 1));
    out.push(bytes.subarray(1));
    expect(out.truncated).toBe(true);
    expect(parts.join('')).toBe('ğü');
    expect(out.text).toBe('ğü�'.slice(0, 2) + out.text.slice(2));
  });
});

describe('archive', () => {
  it('dosyalar code/ altına, stdin tmp/.oc-stdin olarak yazılır; satır sonları LF olur', async () => {
    const archive = await buildSetupArchive([{ name: 'main.py', content: 'print(1)\r\n' }], 'a\r\nb');
    const entries: Record<string, string> = {};
    const extract = tar.extract();
    await new Promise<void>((resolve) => {
      extract.on('entry', (header, stream, next) => {
        let text = '';
        stream.on('data', (d) => (text += (d as Buffer).toString()));
        stream.on('end', () => {
          entries[header.name] = text;
          next();
        });
      });
      extract.on('finish', resolve);
      extract.end(archive);
    });
    expect(entries).toEqual({ 'code/main.py': 'print(1)\n', 'tmp/.oc-stdin': 'a\nb' });
  });

  it('klasördeki dosyalar için klasör girdileri önce, yazılabilir olarak eklenir', async () => {
    const archive = await buildSetupArchive(
      [
        { name: 'main.py', content: '' },
        { name: 'lib/alt/x.py', content: 'x' },
        { name: 'lib/y.py', content: 'y' },
      ],
      null,
    );
    const headers: { name: string; type: string; mode: number }[] = [];
    const extract = tar.extract();
    await new Promise<void>((resolve) => {
      extract.on('entry', (header, stream, next) => {
        headers.push({ name: header.name, type: header.type ?? '', mode: header.mode ?? 0 });
        stream.on('end', next);
        stream.resume();
      });
      extract.on('finish', resolve);
      extract.end(archive);
    });
    expect(headers.map((h) => h.name)).toEqual(['code/lib/', 'code/lib/alt/', 'code/main.py', 'code/lib/alt/x.py', 'code/lib/y.py']);
    expect(headers[0]).toMatchObject({ type: 'directory', mode: 0o777 });
  });

  it('readWrittenFiles klasördeki dosyaları alır, çok derin olanı atlar', async () => {
    const pack = tar.pack();
    pack.entry({ name: './', type: 'directory' });
    pack.entry({ name: './main.py' }, 'print(1)\n');
    pack.entry({ name: './lib/', type: 'directory' });
    pack.entry({ name: './lib/util.py' }, 'x = 2\n');
    pack.entry({ name: './bos/', type: 'directory' });
    pack.entry({ name: './a/b/c/d/x.txt' }, 'x');
    pack.finalize();
    const chunks: Buffer[] = [];
    for await (const chunk of pack) chunks.push(chunk as Buffer);
    const language = { fileName: 'main.py', allowedExtensions: ['.py', '.txt'] };
    const { files, warnings } = await readWrittenFiles(Buffer.concat(chunks), language, [
      { name: 'main.py', content: 'print(1)\n' },
      { name: 'lib/eski.py', content: '' },
    ]);
    expect(files.map((f) => `${f.status}:${f.name}`)).toEqual(['added:lib/util.py', 'deleted:lib/eski.py']);
    expect(warnings.join(' ')).toMatch(/iç içe/);
  });

  it('readFigures sıralı PNG dosyalarını alır, büyük ve PNG olmayanları atlar', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
    const pack = tar.pack();
    pack.entry({ name: 'figure_1.png' }, png);
    pack.entry({ name: 'figure_2.png' }, Buffer.alloc(100));
    pack.entry({ name: 'figure_3.png' }, Buffer.concat([png, Buffer.alloc(1000)]));
    pack.entry({ name: 'figure_4.png' }, png);
    pack.entry({ name: 'figure_6.png' }, png);
    pack.finalize();
    const chunks: Buffer[] = [];
    for await (const chunk of pack) chunks.push(chunk as Buffer);
    const { images, warnings } = await readFigures(Buffer.concat(chunks), 10, 500);
    expect(images).toHaveLength(2); // 1 ve 4 (2 PNG değil, 3 çok büyük, 5 yok → 6 alınmaz)
    expect(warnings).toEqual(['figure_3.png çok büyük olduğu için gösterilmedi.']);
  });
});

describe('Semaphore', () => {
  it('boş yer açılınca sıradakini alır, süre dolunca false döner', async () => {
    const s = new Semaphore(1);
    expect(s.tryAcquire()).toBe(true);
    expect(await s.acquire(20)).toBe(false);
    const waiting = s.acquire(1000);
    s.release();
    expect(await waiting).toBe(true);
  });
});
