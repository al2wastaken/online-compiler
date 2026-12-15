import { afterAll, expect, it } from 'vitest';
import { InteractiveSession } from '../../src/runner/interactive';
import { C, PYTHON, createRunner, describe, filesFor, language } from './helpers';

/** Terminal (etkileşimli çalıştırma) testleri. Web'deki terminal aynı runInteractive'i kullanır. */
const runner = createRunner();
afterAll(() => runner.close());

function session() {
  let stdout = '';
  let started = false;
  const s = new InteractiveSession({
    onStdout: (t) => (stdout += t),
    onStderr: () => {},
    onStatus: (t) => {
      if (t === 'Çalışıyor') started = true;
    },
    onCompileFinished: () => {},
  });
  return { s, out: () => stdout, started: () => started };
}

async function waitFor(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (condition()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return condition();
}

it.concurrent.for([
  {
    name: 'Soru → girdi → cevap (Python)',
    id: PYTHON,
    code: "ad = input('Adınız: ')\nyas = int(input('Yaşınız: '))\nprint(f'Merhaba {ad}, seneye {yas + 1} yaşındasınız')\n",
    prompts: ['Adınız: ', 'Yaşınız: '],
    answers: ['Ayşe', '20'],
    expected: 'Merhaba Ayşe, seneye 21 yaşındasınız',
  },
  {
    name: 'Soru → girdi → cevap (C, printf + scanf)',
    id: C,
    code:
      '#include <stdio.h>\n\nint main(void)\n{\n    int x;\n    printf("Sayı girin: ");\n' +
      '    scanf("%d", &x);\n    printf("Karesi: %d\\n", x * x);\n    return 0;\n}\n',
    prompts: ['Sayı girin: '],
    answers: ['7'],
    expected: 'Karesi: 49',
  },
])('$name: soru girdiden önce görünür, cevap programa ulaşır', async (t) => {
  const { s, out } = session();
  const run = runner.runInteractive(language(t.id), filesFor(t.id, t.code), s);
  for (let i = 0; i < t.prompts.length; i++) {
    const prompt = t.prompts[i]!;
    expect(await waitFor(() => out().includes(prompt), 30_000), `"${prompt}" sorusu gelmedi: ${out()}`).toBe(true);
    s.write(t.answers[i] + '\n');
  }
  const result = await run;
  expect(result.exitCode, describe(result)).toBe(0);
  expect(result.stdout).toContain(t.expected);
});

// Windows'ta Docker'a named pipe ile bağlanılınca EOF gönderilemez (bkz. InteractiveSession.end)
(runner.eofSupported ? it.concurrent : it.skip)('EOF ile girdiyi bitirme (Python)', async () => {
  const { s, started } = session();
  const run = runner.runInteractive(
    language(PYTHON),
    filesFor(PYTHON, "import sys\nsatirlar = sys.stdin.read().splitlines()\nprint(len(satirlar), 'satır okundu')\n"),
    s,
  );
  let finished = false;
  void run.then(() => (finished = true));
  await waitFor(started, 30_000);
  s.write('bir\niki\n');
  s.write('üç\n');
  await new Promise((r) => setTimeout(r, 1500));
  expect(finished, 'program EOF gelmeden bitti').toBe(false);
  s.end();
  const result = await run;
  expect(result.exitCode, describe(result)).toBe(0);
  expect(result.stdout).toContain('3 satır okundu');
});

it.concurrent('Durdur düğmesi (Python sonsuz döngü)', async () => {
  const { s, started } = session();
  const run = runner.runInteractive(language(PYTHON), filesFor(PYTHON, 'while True:\n    pass\n'), s);
  await waitFor(started, 30_000);
  await new Promise((r) => setTimeout(r, 2000));
  const t0 = Date.now();
  s.stop();
  const result = await run;
  expect(result.stopped).toBe(true);
  expect(result.exitCode).toBe(137);
  expect(Date.now() - t0).toBeLessThan(8000);
});

it.concurrent('Girdi beklerken zaman aşımı (sınır 4 sn)', async () => {
  const shortRunner = createRunner({ interactiveTimeoutSeconds: 4, poolSize: 0 });
  try {
    const { s } = session();
    const result = await shortRunner.runInteractive(
      language(PYTHON),
      filesFor(PYTHON, "ad = input('Adınız: ')\nprint(ad)\n"),
      s,
    );
    expect(result.timedOut, describe(result)).toBe(true);
    expect(result.exitCode).toBe(137);
  } finally {
    await shortRunner.close();
  }
});
