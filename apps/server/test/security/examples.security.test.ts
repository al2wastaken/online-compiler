import { afterAll, expect, it } from 'vitest';
import examples from '../../src/db/seed/examples.json' with { type: 'json' };
import { createRunner, describe, filesFor, language } from './helpers';

/** Seed'deki tüm örnek programlar kendi örnek girdileriyle hatasız çalışmalı. */
const runner = createRunner();
afterAll(() => runner.close());

it.concurrent.for(examples)('örnek: [$languageId] $title', async (example) => {
  const result = await runner.run(
    language(example.languageId),
    filesFor(example.languageId, example.code),
    example.stdin ?? '',
  );
  const ok = !result.systemError && !result.compileFailed && !result.timedOut && result.exitCode === 0;
  expect(ok, describe(result)).toBe(true);
});
