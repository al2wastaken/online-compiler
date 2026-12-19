import {
  MAX_DATABASE_BYTES,
  SQLITE_HEADER,
  extensionOf,
  isNotes,
  isSql,
  sourcePaths,
  validateWorkspace,
  type SourceFile,
} from '@oc/shared';
import Docker from 'dockerode';
import { Writable, type Duplex } from 'node:stream';
import { buildSetupArchive, normalizeNewLines, readFigures, readWrittenFiles } from './archive';
import { base64Chunks, buildCommand } from './command';
import type { InteractiveSession } from './interactive';
import { LimitedOutput } from './limited-output';
import { ContainerPool } from './pool';
import { Semaphore } from './semaphore';
import {
  emptyResult,
  systemErrorResult,
  type RunOptions,
  type RunResult,
  type RunnerLanguage,
  type RunnerSettings,
  type WrittenFile,
} from './types';

// languages tablosu güvenilir kaynak olsa da yine de kontrol edilir (savunma derinliği)
const SAFE_FILE_NAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;
const SAFE_IMAGE_NAME = /^[a-z0-9][a-z0-9._/:-]*$/;
/** SQL çalışma ortamlarında veritabanı dosyasının konteynerdeki yeri (seed'deki komutlarla aynı). */
const DATABASE_PATH = '/tmp/oc.db';
/** Veritabanı konteynere bu büyüklükte parçalarla yazılır (exec argümanlarının toplam sınırı ~2 MB). */
const DATABASE_CHUNK_BYTES = 512 * 1024;

interface ExecOptions {
  user: string;
  timeoutMs: number;
  maxOutputBytes: number;
  onStdout?: (text: string) => void;
  onStderr?: (text: string) => void;
  session?: InteractiveSession;
}

interface ExecOutcome {
  stdout: string;
  stderr: string;
  /** Süre dolduysa veya durdurulduysa 137 (SIGKILL). */
  exitCode: number | null;
  timedOut: boolean;
  stopped: boolean;
  truncated: boolean;
  durationMs: number;
  /** Konteyner öldürüldü; sonraki adımlar (grafikleri okuma) yapılamaz. */
  killed: boolean;
}

/**
 * Kullanıcı kodunu Docker konteynerinde çalıştırır (eski CodeRunner.cs'in karşılığı).
 *
 * Her çalıştırma için havuzdan temiz bir konteyner alınır (bkz. pool.ts; ağ yok, salt okunur kök, bellek/CPU/işlem
 * sınırı, tüm yetkiler kaldırılmış, root olmayan kullanıcı). Ardından:
 *   1. Dosyalar tar arşivi olarak konteynere yazılır (/code; programın kullanıcısıyla, program da yazabilir).
 *      Klasör bağlama (bind mount) kullanılmaz: sunucuda geçici klasör açılmaz, yol çevirisi gerekmez.
 *   2. Derlenen dillerde derleme komutu çalışır (çıktı /build'e).
 *   3. Program çalışır. Toplu çalıştırmada stdin dosyadan verilir; etkileşimlide terminalden akar.
 *   4. Python grafikleri /out'tan, programın değiştirdiği/oluşturduğu dosyalar /code'dan okunur.
 *   5. Konteyner her durumda silinir. Süre dolarsa konteyner öldürülür.
 *
 * Hiçbir durumda istisna fırlatmaz; hatalar RunResult.systemError içinde döner. Tek bir örnek paylaşılmalıdır.
 */
export class CodeRunner {
  readonly docker: Docker;
  readonly pool: ContainerPool;
  private readonly slots: Semaphore;
  /** Windows'ta named pipe ile bağlanılıyorsa stdin yarım kapatılamaz (bkz. InteractiveSession.end). */
  readonly eofSupported: boolean;

  constructor(
    readonly settings: RunnerSettings,
    docker?: Docker,
  ) {
    this.docker = docker ?? new Docker();
    this.pool = new ContainerPool(this.docker, settings);
    this.slots = new Semaphore(settings.maxConcurrentRuns);
    const socketPath = String((this.docker.modem as { socketPath?: unknown }).socketPath ?? '');
    this.eofSupported = !socketPath.startsWith('//./pipe');
  }

  /** Kodu toplu çalıştırır: stdin baştan verilir ve sonunda EOF gelir (AI run_program ve testler). */
  run(language: RunnerLanguage, files: readonly SourceFile[], stdin = '', options: RunOptions = {}): Promise<RunResult> {
    return this.execute(language, files, stdin, null, this.settings.runTimeoutSeconds, options);
  }

  /**
   * Kodu etkileşimli çalıştırır: çıktı geldikçe session.handlers'a iletilir, kullanıcının yazdıkları programa gider.
   * Program bitene kadar bekler.
   */
  async runInteractive(
    language: RunnerLanguage,
    files: readonly SourceFile[],
    session: InteractiveSession,
    options: RunOptions = {},
  ): Promise<RunResult> {
    try {
      return await this.execute(language, files, null, session, this.settings.interactiveTimeoutSeconds, options);
    } finally {
      session.detach();
    }
  }

  /** Docker'a ulaşılabiliyor mu? Sorun yoksa null, varsa kullanıcıya gösterilebilecek mesaj. */
  async checkDocker(): Promise<string | null> {
    try {
      await this.docker.ping();
      return null;
    } catch (error) {
      return describeDockerError(error);
    }
  }

  async close(): Promise<void> {
    await this.pool.close();
  }

  private async execute(
    language: RunnerLanguage,
    files: readonly SourceFile[],
    stdin: string | null,
    session: InteractiveSession | null,
    timeoutSeconds: number,
    options: RunOptions = {},
  ): Promise<RunResult> {
    const s = this.settings;
    if (isNotes(language)) return systemErrorResult("Not çalışma ortamları çalıştırılmaz.");
    if (
      !SAFE_FILE_NAME.test(language.fileName) ||
      !SAFE_IMAGE_NAME.test(language.dockerImage) ||
      !language.runCommand.trim()
    ) {
      return systemErrorResult('Dil kaydı geçersiz (dosya adı, imaj veya komut hatalı).');
    }
    // Dosya adları kullanıcıdan gelir: konteynere yazmadan önce beyaz listeyle tekrar doğrula
    const filesError = validateWorkspace(language, files);
    if (filesError) return systemErrorResult(filesError);
    if (stdin !== null && Buffer.byteLength(stdin, 'utf8') > s.maxStdinBytes) {
      return systemErrorResult(`Girdi (stdin) en fazla ${s.maxStdinBytes / 1024} KB olabilir.`);
    }
    const sources = sourcePaths(language, files);
    const needsCompile = !!language.compileCommand?.trim();
    const sql = isSql(language);
    let entry: string | undefined;
    if (sql) {
      // Çalıştırılacak .sql dosyası: editörde açık olan; yoksa ana dosya, o da yoksa ilk .sql dosyası
      const sqlFiles = files.filter((f) => extensionOf(f.name) === '.sql').map((f) => f.name);
      const chosen = [options.entry, language.fileName].find((name) => !!name && sqlFiles.includes(name)) ?? sqlFiles[0];
      if (!chosen) return systemErrorResult('Çalıştırılacak .sql dosyası yok.');
      entry = '/code/' + chosen;
      const databaseError = checkDatabase(options.database);
      if (databaseError) return systemErrorResult(databaseError);
    }

    // Aynı anda en fazla N çalıştırma: boş yer yoksa bir süre bekle
    if (!this.slots.tryAcquire()) {
      session?.handlers.onStatus('Sırada bekleniyor…');
      if (!(await this.slots.acquire(s.queueWaitSeconds * 1000))) {
        return systemErrorResult('Sunucu şu anda çok meşgul. Lütfen birkaç saniye sonra tekrar deneyin.');
      }
    }

    let container: Docker.Container | null = null;
    try {
      container = await this.pool.take(language.dockerImage, needsCompile ? s.compileMemoryBytes : s.runMemoryBytes);
      const result = emptyResult();

      // 1) Dosyaları yaz. Arşiv base64 olarak argümanlarla gider (stdin kullanılmaz: Windows'taki geliştirme
      //    ortamında exec stdin'i kapatılamıyor). Programın kullanıcısıyla yazılır: dosyalar onun olur ve program
      //    "veri.txt"yi değiştirebilir. /code ve /tmp herkesin yazabildiği (1777) bellek alanlarıdır.
      const archive = await buildSetupArchive(files, session ? null : (stdin ?? ''));
      const setup = await this.exec(
        container,
        ['sh', '-c', 'printf %s "$@" | base64 -d | tar -x -C / --no-same-owner', 'oc-setup', ...base64Chunks(archive)],
        { user: s.containerUser, timeoutMs: 15_000, maxOutputBytes: 4096 },
      );
      if (setup.exitCode !== 0) {
        return systemErrorResult('Dosyalar konteynere kopyalanamadı: ' + (setup.stderr || setup.stdout).trim());
      }
      if (sql && options.database?.length) {
        const copyError = await this.writeDatabase(container, options.database);
        if (copyError) return systemErrorResult(copyError);
      }

      // 2) Derleme (gerekirse). Derleme etkileşimli değildir.
      if (needsCompile) {
        session?.handlers.onStatus('Derleniyor…');
        const compile = await this.exec(
          container,
          withTimeout(buildCommand(language.compileCommand!, sources), s.compileTimeoutSeconds),
          { user: s.containerUser, timeoutMs: s.compileTimeoutSeconds * 1000, maxOutputBytes: s.maxOutputBytes },
          session,
        );
        // Uyarılar başarılı derlemede de gösterilsin diye çıktı her durumda saklanır
        result.compileOutput = (compile.stdout + compile.stderr).trim();
        result.compileDurationMs = compile.durationMs;
        const failed = compile.timedOut || compile.stopped || compile.exitCode !== 0;
        session?.handlers.onCompileFinished(result.compileOutput, failed);
        if (compile.stopped) {
          result.stopped = true;
          result.warnings.push('Program çalıştırılmadan durduruldu.');
          return result;
        }
        if (failed) {
          result.compileFailed = true;
          result.exitCode = compile.exitCode;
          if (compile.timedOut)
            result.warnings.push(`Derleme ${s.compileTimeoutSeconds} saniyede bitmedi ve durduruldu.`);
          if (compile.truncated) result.warnings.push('Derleme çıktısı çok uzun olduğu için kesildi.');
          return result;
        }
        // Derleyici daha çok bellek ister; program çalışırken sınırı normale indir
        if (s.compileMemoryBytes !== s.runMemoryBytes) {
          await container.update({ Memory: s.runMemoryBytes, MemorySwap: s.runMemoryBytes }).catch(() => undefined);
        }
      }

      // 3) Çalıştırma
      session?.handlers.onStatus('Çalışıyor');
      const command = withTimeout(buildCommand(language.runCommand, sources, entry), timeoutSeconds);
      const run = await this.exec(
        container,
        session ? command : ['sh', '-c', 'exec "$@" < /tmp/.oc-stdin', 'oc-run', ...command],
        {
          user: s.containerUser,
          timeoutMs: timeoutSeconds * 1000,
          maxOutputBytes: s.maxOutputBytes,
          ...(session ? { onStdout: session.handlers.onStdout, onStderr: session.handlers.onStderr, session } : {}),
        },
        session,
      );
      result.stdout = run.stdout;
      result.stderr = run.stderr;
      result.exitCode = run.exitCode;
      result.durationMs = run.durationMs;
      result.timedOut = run.timedOut;
      result.stopped = run.stopped;
      result.outputTruncated = run.truncated;

      if (run.stopped) result.warnings.push('Program kullanıcı tarafından durduruldu.');
      else if (run.timedOut)
        result.warnings.push(`Zaman aşımı: program ${timeoutSeconds} saniye içinde bitmedi ve durduruldu.`);
      else if (run.exitCode === 137) {
        // 137 = 128 + SIGKILL. Zaman aşımı yoksa en olası neden bellek sınırının aşılmasıdır.
        result.memoryLimitExceeded = true;
        result.warnings.push(
          `Program sonlandırıldı (kod 137). Büyük ihtimalle bellek sınırı (${s.runMemoryBytes / 1024 / 1024} MB) aşıldı.`,
        );
      }
      if (run.truncated) result.warnings.push(`Çıktı ${s.maxOutputBytes / 1024} KB sınırını aştığı için kesildi.`);

      // 4) SQL: veritabanının yeni hâli. Program yarıda kesildiyse değişiklikler saklanmaz (dosya tutarsız olabilir).
      if (sql) {
        if (run.killed) {
          result.warnings.push('Çalıştırma yarıda kesildiği için veritabanındaki değişiklikler kaydedilmedi.');
        } else {
          const database = await this.readDatabase(container);
          if (database === null) result.warnings.push('Veritabanı okunamadı; değişiklikler kaydedilmedi.');
          else if (database.length > 0 && !database.equals(options.database ?? Buffer.alloc(0)))
            result.database = database;
        }
        return result;
      }

      // 5) Grafikler (konteyner hâlâ ayaktaysa)
      if (!run.killed) {
        const figures = await this.readOutFolder(container);
        result.images = figures.images;
        result.warnings.push(...figures.warnings);
        const written = await this.readCodeFolder(container, language, files);
        result.writtenFiles = written.files;
        result.warnings.push(...written.warnings);
      }
      return result;
    } catch (error) {
      return systemErrorResult(describeDockerError(error, language.dockerImage));
    } finally {
      if (container) this.pool.discard(container);
      this.slots.release();
    }
  }

  /** Veritabanı dosyasını konteynere yazar (parça parça; her parça ayrı exec). Sorun yoksa null. */
  private async writeDatabase(container: Docker.Container, data: Buffer): Promise<string | null> {
    for (let offset = 0; offset < data.length; offset += DATABASE_CHUNK_BYTES) {
      const chunk = data.subarray(offset, offset + DATABASE_CHUNK_BYTES);
      const redirect = offset === 0 ? '>' : '>>';
      const write = await this.exec(
        container,
        ['sh', '-c', `printf %s "$@" | base64 -d ${redirect} ${DATABASE_PATH}`, 'oc-db', ...base64Chunks(chunk)],
        { user: this.settings.containerUser, timeoutMs: 15_000, maxOutputBytes: 4096 },
      );
      if (write.exitCode !== 0) return 'Veritabanı konteynere kopyalanamadı: ' + (write.stderr || write.stdout).trim();
    }
    return null;
  }

  /** Veritabanı dosyasını okur; dosya yoksa boş, okunamazsa veya sınırı aşarsa null. */
  private async readDatabase(container: Docker.Container): Promise<Buffer | null> {
    return this.execRaw(
      container,
      ['sh', '-c', `cat ${DATABASE_PATH} 2>/dev/null || true`],
      this.settings.containerUser,
      10_000,
      MAX_DATABASE_BYTES + 64 * 1024,
    );
  }

  /** /out klasöründeki figure_N.png dosyalarını okur. */
  private async readOutFolder(container: Docker.Container): Promise<{ images: string[]; warnings: string[] }> {
    const s = this.settings;
    const names = Array.from({ length: s.maxImages }, (_, i) => `figure_${i + 1}.png`);
    const listing = await this.execRaw(
      container,
      ['tar', '-c', '-C', '/out', '--no-recursion', '--ignore-failed-read', ...names],
      s.containerUser,
      10_000,
      s.maxImages * s.maxImageBytes + 1024 * 1024,
    );
    if (!listing || listing.length === 0) return { images: [], warnings: [] };
    try {
      return await readFigures(listing, s.maxImages, s.maxImageBytes);
    } catch {
      return { images: [], warnings: ['Grafikler okunamadı.'] };
    }
  }

  /** Programın /code'da oluşturduğu, değiştirdiği veya sildiği dosyaları workspace kurallarına göre okur. */
  private async readCodeFolder(
    container: Docker.Container,
    language: RunnerLanguage,
    files: readonly SourceFile[],
  ): Promise<{ files: WrittenFile[]; warnings: string[] }> {
    // /code en fazla 4 MB'tır (pool.ts); tar başlıkları için pay bırakılır
    const listing = await this.execRaw(
      container,
      ['tar', '-c', '-C', '/code', '.'],
      this.settings.containerUser,
      10_000,
      6 * 1024 * 1024,
    );
    if (!listing || listing.length === 0) return { files: [], warnings: [] };
    try {
      const original = files.map((f) => ({ name: f.name, content: normalizeNewLines(f.content) }));
      return await readWrittenFiles(listing, language, original);
    } catch {
      return { files: [], warnings: ['Programın yazdığı dosyalar okunamadı.'] };
    }
  }

  /**
   * Konteynerde bir komut çalıştırır; stdout/stderr ayrı ve boyut sınırlı okunur. Süre dolarsa veya durdurma
   * istenirse konteynerin tamamı öldürülür (programın alt süreçleri de ölsün).
   */
  private async exec(
    container: Docker.Container,
    cmd: string[],
    options: ExecOptions,
    stopSource?: InteractiveSession | null,
  ): Promise<ExecOutcome> {
    const interactive = !!options.session;
    const exec = await container.exec({
      Cmd: cmd,
      User: options.user,
      WorkingDir: '/code',
      AttachStdin: interactive,
      AttachStdout: true,
      AttachStderr: true,
    });
    const stream = (await exec.start({ hijack: true, stdin: interactive })) as Duplex;
    const stdout = new LimitedOutput(options.maxOutputBytes, options.onStdout);
    const stderr = new LimitedOutput(options.maxOutputBytes, options.onStderr);
    this.docker.modem.demuxStream(stream, sink(stdout), sink(stderr));

    const started = performance.now();
    const outcome: ExecOutcome = {
      stdout: '',
      stderr: '',
      exitCode: null,
      timedOut: false,
      stopped: false,
      truncated: false,
      durationMs: 0,
      killed: false,
    };

    const kill = () => {
      if (outcome.killed) return;
      outcome.killed = true;
      container.kill().catch(() => undefined);
      // Docker bağlantıyı kapatmazsa en geç 5 sn sonra biz kapatırız
      setTimeout(() => stream.destroy(), 5000).unref();
    };
    const timer = setTimeout(() => {
      outcome.timedOut = true;
      kill();
    }, options.timeoutMs);
    const onStop = () => {
      outcome.stopped = true;
      kill();
    };
    if (stopSource) {
      if (stopSource.stopRequested) onStop();
      else if (options.session) options.session.attach(stream, this.eofSupported, onStop);
      else stopSource.onStop(onStop);
    }

    await new Promise<void>((resolve) => {
      stream.on('end', resolve);
      stream.on('close', resolve);
      stream.on('error', () => resolve());
    });
    clearTimeout(timer);
    if (stopSource && !options.session) stopSource.onStop(null);

    outcome.durationMs = Math.round(performance.now() - started);
    outcome.stdout = stdout.text;
    outcome.stderr = stderr.text;
    outcome.truncated = stdout.truncated || stderr.truncated;
    if (outcome.killed) {
      outcome.exitCode = 137;
    } else {
      try {
        outcome.exitCode = (await exec.inspect()).ExitCode ?? null;
      } catch {
        outcome.exitCode = null;
      }
    }
    return outcome;
  }

  /** Konteynerde komut çalıştırıp stdout'u ham bayt olarak döndürür (en fazla maxBytes; aşarsa null). */
  private async execRaw(
    container: Docker.Container,
    cmd: string[],
    user: string,
    timeoutMs: number,
    maxBytes: number,
  ): Promise<Buffer | null> {
    const exec = await container.exec({ Cmd: cmd, User: user, AttachStdout: true, AttachStderr: true });
    const stream = (await exec.start({ hijack: true, stdin: false })) as Duplex;
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    const out = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > maxBytes) {
          tooBig = true;
          stream.destroy();
        } else chunks.push(chunk);
        callback();
      },
    });
    this.docker.modem.demuxStream(stream, out, new Writable({ write: (_c, _e, cb) => cb() }));
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        stream.destroy();
        resolve();
      }, timeoutMs);
      const finish = () => {
        clearTimeout(timer);
        resolve();
      };
      stream.on('end', finish);
      stream.on('close', finish);
      stream.on('error', finish);
    });
    return tooBig ? null : Buffer.concat(chunks);
  }
}

/** Tarayıcıdan gelen veritabanı dosyasını kontrol eder (boyut ve SQLite başlığı). Sorun yoksa null. */
export function checkDatabase(data: Buffer | null | undefined): string | null {
  if (!data || data.length === 0) return null;
  if (data.length > MAX_DATABASE_BYTES)
    return `Veritabanı en fazla ${MAX_DATABASE_BYTES / 1024 / 1024} MB olabilir.`;
  if (data.subarray(0, 16).toString('latin1') !== SQLITE_HEADER) return 'Veritabanı dosyası geçerli bir SQLite dosyası değil.';
  return null;
}

/**
 * İkinci güvence: komut konteynerin içinde de "timeout" ile sarılır. Sunucu konteyneri öldüremese bile program süre
 * + 5 saniye sonra kendiliğinden ölür.
 */
function withTimeout(command: string[], seconds: number): string[] {
  return ['timeout', '-s', 'KILL', String(seconds + 5), ...command];
}

function sink(output: LimitedOutput): Writable {
  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      output.push(chunk);
      callback();
    },
  });
}

/** Docker'ın hata mesajlarını anlaşılır Türkçe mesajlara çevirir. */
export function describeDockerError(error: unknown, image?: string): string {
  const e = error as { statusCode?: number; code?: string; message?: string; json?: { message?: string } };
  const message = e?.json?.message ?? e?.message ?? String(error);
  if (e?.statusCode === 404 && /no such image/i.test(message)) {
    return `Docker imajı bulunamadı${image ? ` (${image})` : ''}. Dil imajlarını oluşturun (docker/build-images).`;
  }
  if (['ECONNREFUSED', 'ENOENT', 'EPIPE', 'ECONNRESET'].includes(e?.code ?? '')) {
    return 'Docker çalışmıyor. Docker servisini başlatıp tekrar deneyin.';
  }
  if (e?.code === 'EACCES' || /permission denied/i.test(message)) {
    return "Docker'a erişim izni yok. Sunucuyu çalıştıran kullanıcı docker grubunda olmalı.";
  }
  return 'Docker hatası: ' + message;
}
