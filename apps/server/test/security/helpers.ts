import type { SourceFile } from '@oc/shared';
import { languages } from '../../src/db/seed/languages';
import { CodeRunner } from '../../src/runner/code-runner';
import type { RunResult, RunnerLanguage, RunnerSettings } from '../../src/runner/types';

export const PYTHON = 1;
export const C = 2;
export const CPP = 3;
export const JAVA = 4;
export const CSHARP = 5;
export const JAVASCRIPT = 6;
export const RUST = 7;
export const NOTES = 8;
export const POSTGRES = 9;
export const MYSQL = 10;
export const TSQL = 11;
export const SQLITE = 12;

export function language(id: number): RunnerLanguage {
  const row = languages.find((l) => l.id === id);
  if (!row) throw new Error('dil yok: ' + id);
  return {
    name: row.name,
    dockerImage: row.docker_image,
    fileName: row.file_name,
    compileCommand: row.compile_command ?? null,
    runCommand: row.run_command,
    allowedExtensions: row.allowed_extensions ?? [],
    kind: row.kind ?? 'code',
    sqlDialect: row.sql_dialect ?? null,
  };
}

export const MB = 1024 * 1024;

/** Eski CodeRunnerSettings varsayılanlarıyla aynı değerler. */
export function testSettings(overrides: Partial<RunnerSettings> = {}): RunnerSettings {
  return {
    runTimeoutSeconds: 10,
    interactiveTimeoutSeconds: 60,
    compileTimeoutSeconds: 30,
    maxOutputBytes: 64 * 1024,
    maxConcurrentRuns: 3,
    queueWaitSeconds: 120,
    runMemoryBytes: 256 * MB,
    compileMemoryBytes: 512 * MB,
    cpus: 0.5,
    pidsLimit: 64,
    maxFileSizeBytes: 16 * MB,
    maxImages: 10,
    maxImageBytes: 2 * MB,
    maxStdinBytes: 64 * 1024,
    poolSize: 1,
    poolMaxIdleSeconds: 300,
    containerUser: '10001:10001',
    runtime: process.env.RUNNER_RUNTIME || undefined,
    ...overrides,
  };
}

export function createRunner(overrides: Partial<RunnerSettings> = {}): CodeRunner {
  return new CodeRunner(testSettings(overrides));
}

/** Tek dosyalı çalıştırma: kod dilin ana dosyasına yazılır. */
export function filesFor(languageId: number, code: string, extra: SourceFile[] = []): SourceFile[] {
  return [{ name: language(languageId).fileName, content: code }, ...extra];
}

export const has = (text: string | null | undefined, part: string) =>
  !!text && text.toLowerCase().includes(part.toLowerCase());

export const hasWarning = (r: RunResult, part: string) => r.warnings.some((w) => has(w, part));

/** Kısa özet (başarısız testlerin mesajında görünür). */
export function describe(r: RunResult): string {
  return JSON.stringify({
    systemError: r.systemError,
    exitCode: r.exitCode,
    timedOut: r.timedOut,
    stdout: r.stdout.slice(0, 300),
    stderr: r.stderr.slice(0, 500),
    compile: r.compileOutput?.slice(0, 300),
    images: r.images.length,
    warnings: r.warnings,
  });
}
