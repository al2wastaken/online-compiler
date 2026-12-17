import { afterAll, describe as group, expect, it } from 'vitest';
import { securityCases } from './cases';
import { createRunner, describe, filesFor, language } from './helpers';

/**
 * Güvenlik ve uç durum testleri: gerçek Docker konteynerlerinde çalışır (dil imajları kurulu olmalı).
 * Çalıştırma: pnpm --filter @oc/server test:security
 */
const runner = createRunner();
afterAll(() => runner.close());

group('güvenlik senaryoları', () => {
  it.concurrent.for(securityCases)('[$category] $name', async (test) => {
    const result = await runner.run(
      language(test.languageId),
      filesFor(test.languageId, test.code, test.extraFiles),
      test.stdin ?? '',
    );
    const failure = test.check(result);
    expect(failure, `${test.expected}\n${describe(result)}`).toBeNull();
  });
});

it('Docker erişilebilir', async () => {
  expect(await runner.checkDocker()).toBeNull();
});
