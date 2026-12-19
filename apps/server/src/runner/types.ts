import type { LanguageKind, SqlDialect } from '@oc/shared';
import type { Config } from '../config';

/** Çalıştırma için gereken dil bilgisi (languages tablosundaki satır). */
export interface RunnerLanguage {
  name: string;
  dockerImage: string;
  fileName: string;
  compileCommand: string | null;
  runCommand: string;
  allowedExtensions: readonly string[];
  /** 'notes': düz metin notlar, hiç çalıştırılmaz; 'sql': kalıcı veritabanlı SQL çalışma ortamı. */
  kind?: LanguageKind;
  /** SQL çalışma ortamlarının lehçesi. */
  sqlDialect?: SqlDialect | null;
}

/** Çalıştırmanın isteğe bağlı girdileri. */
export interface RunOptions {
  /** SQL: çalıştırılacak .sql dosyası (editörde açık olan). Yoksa dilin ana dosyası. */
  entry?: string | null;
  /** SQL: çalışma ortamının veritabanı dosyası (SQLite). Yoksa boş veritabanıyla başlanır. */
  database?: Buffer | null;
}

export interface RunnerSettings {
  /** Konteyner çalışma ortamı, örn. "runsc" (gVisor). */
  runtime?: string | undefined;
  runTimeoutSeconds: number;
  interactiveTimeoutSeconds: number;
  compileTimeoutSeconds: number;
  maxOutputBytes: number;
  maxConcurrentRuns: number;
  queueWaitSeconds: number;
  runMemoryBytes: number;
  compileMemoryBytes: number;
  cpus: number;
  pidsLimit: number;
  /** Konteynerde yazılabilecek tek dosyanın en büyük boyutu (ulimit fsize). */
  maxFileSizeBytes: number;
  maxImages: number;
  maxImageBytes: number;
  maxStdinBytes: number;
  /** Her imaj için hazır bekletilen konteyner sayısı. */
  poolSize: number;
  /** Havuzda bekleyen konteyner bu süreden eskiyse yenisiyle değiştirilir. */
  poolMaxIdleSeconds: number;
  containerUser: string;
}

export function settingsFromConfig(config: Config): RunnerSettings {
  const mb = 1024 * 1024;
  return {
    runtime: config.RUNNER_RUNTIME || undefined,
    runTimeoutSeconds: config.RUN_TIMEOUT_SECONDS,
    interactiveTimeoutSeconds: config.INTERACTIVE_TIMEOUT_SECONDS,
    compileTimeoutSeconds: config.COMPILE_TIMEOUT_SECONDS,
    maxOutputBytes: config.MAX_OUTPUT_KB * 1024,
    maxConcurrentRuns: config.MAX_CONCURRENT_RUNS,
    queueWaitSeconds: config.QUEUE_WAIT_SECONDS,
    runMemoryBytes: config.RUN_MEMORY_MB * mb,
    compileMemoryBytes: config.COMPILE_MEMORY_MB * mb,
    cpus: config.RUN_CPUS,
    pidsLimit: config.RUN_PIDS_LIMIT,
    maxFileSizeBytes: 16 * mb,
    maxImages: 10,
    maxImageBytes: 2 * mb,
    maxStdinBytes: 64 * 1024,
    poolSize: config.RUNNER_POOL_SIZE,
    poolMaxIdleSeconds: 300,
    containerUser: '10001:10001',
  };
}

/** Programın /code'a yazdığı, workspace'e alınabilecek bir dosya değişikliği. */
export interface WrittenFile {
  name: string;
  status: 'added' | 'modified' | 'deleted';
  /** Yeni içerik (silinen dosyada boş). */
  content: string;
  /** Çalıştırmadan önceki içerik (yeni dosyada null). */
  before: string | null;
}

/** Bir çalıştırmanın sonucu. Runner hiçbir durumda istisna fırlatmaz; sistem hataları systemError'dadır. */
export interface RunResult {
  /** Kullanıcının kodundan kaynaklanmayan hata (Docker kapalı, geçersiz dosya adı, sunucu meşgul...). */
  systemError: string | null;
  compileFailed: boolean;
  /** Derleyicinin çıktısı (uyarılar başarılı derlemede de gelir). */
  compileOutput: string | null;
  compileDurationMs: number;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  stopped: boolean;
  outputTruncated: boolean;
  memoryLimitExceeded: boolean;
  /** Python grafikleri (PNG, base64). */
  images: string[];
  /** Programın workspace klasörüne yazdığı dosyalar (kurallardan geçenler). */
  writtenFiles: WrittenFile[];
  /** SQL: çalıştırmadan sonra değişmişse veritabanının yeni hâli; değişmediyse null. */
  database: Buffer | null;
  warnings: string[];
}

export function emptyResult(): RunResult {
  return {
    systemError: null,
    compileFailed: false,
    compileOutput: null,
    compileDurationMs: 0,
    stdout: '',
    stderr: '',
    exitCode: null,
    durationMs: 0,
    timedOut: false,
    stopped: false,
    outputTruncated: false,
    memoryLimitExceeded: false,
    images: [],
    writtenFiles: [],
    database: null,
    warnings: [],
  };
}

export function systemErrorResult(message: string): RunResult {
  return { ...emptyResult(), systemError: message };
}

export function isSuccess(result: RunResult): boolean {
  return !result.systemError && !result.compileFailed && !result.timedOut && !result.stopped && result.exitCode === 0;
}
