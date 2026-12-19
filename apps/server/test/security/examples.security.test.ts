import { readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import examples from '../../src/db/seed/examples.json' with { type: 'json' };
import { languages } from '../../src/db/seed/languages';
import { createRunner, describe, filesFor, language } from './helpers';

/** Seed'deki tüm örnek programlar kendi örnek girdileriyle hatasız çalışmalı (not workspace'inin örneği program değildir). */
const runnable = examples.filter((e) => languages.find((l) => l.id === e.languageId)?.kind !== 'notes');
const runner = createRunner();
afterAll(() => runner.close());

it.concurrent.for(runnable)('örnek: [$languageId] $title', async (example) => {
  const result = await runner.run(
    language(example.languageId),
    filesFor(example.languageId, example.code),
    example.stdin ?? '',
    {
      database:
        'sampleDatabase' in example && example.sampleDatabase
          ? readFileSync(new URL(`../../../web/static/samples/${example.sampleDatabase}.db`, import.meta.url))
          : null,
    },
  );
  const ok = !result.systemError && !result.compileFailed && !result.timedOut && result.exitCode === 0;
  expect(ok, describe(result)).toBe(true);
});
