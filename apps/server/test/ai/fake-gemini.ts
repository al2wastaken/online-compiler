import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Testler için sahte Gemini sunucusu (streamGenerateContent?alt=sse). Gerçek API'ye gitmeden agent'ın akışı, araç
 * çağrıları ve düşünce imzalarının (thoughtSignature) aynen geri gönderilmesi denenir.
 */
export interface FakeRequest {
  model: string;
  body: { contents: { role: string; parts: Record<string, unknown>[] }[] } & Record<string, unknown>;
  apiKey: string | undefined;
}

/** Bir çağrının cevabı: SSE parçaları veya HTTP hata kodu. */
export type FakeResponse = { chunks: object[] } | { status: number };
export type FakeScript = (request: FakeRequest, index: number) => FakeResponse;

export interface FakeGemini {
  url: string;
  requests: FakeRequest[];
  close(): Promise<void>;
}

export async function startFakeGemini(script: FakeScript, port = 0, delayMs = 5): Promise<FakeGemini> {
  const requests: FakeRequest[] = [];
  const server: Server = createServer((req, res) => {
    const match = /\/models\/([^/:]+):streamGenerateContent/.exec(req.url ?? '');
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (raw += chunk));
    req.on('end', async () => {
      if (req.method !== 'POST' || !match) {
        res.writeHead(404).end();
        return;
      }
      const request: FakeRequest = {
        model: decodeURIComponent(match[1]!),
        body: JSON.parse(raw) as FakeRequest['body'],
        apiKey: req.headers['x-goog-api-key'] as string | undefined,
      };
      requests.push(request);
      const response = script(request, requests.length - 1);
      if ('status' in response) {
        res.writeHead(response.status, { 'Content-Type': 'application/json' }).end('{"error":{"message":"sahte hata"}}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const chunk of response.chunks) {
        res.write(`data: ${JSON.stringify(chunk)}\r\n\r\n`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/v1beta/models/`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ---- Parça yardımcıları ----------------------------------------------------------------------------------

export const usage = (input: number, output: number, thoughts = 0) => ({
  usageMetadata: { promptTokenCount: input, candidatesTokenCount: output, thoughtsTokenCount: thoughts },
});

export const parts = (...list: object[]) => ({ candidates: [{ content: { role: 'model', parts: list } }] });

export const finish = (reason = 'STOP') => ({ candidates: [{ content: { role: 'model', parts: [] }, finishReason: reason }] });

/** İsteğin son içeriği (yeni kullanıcı mesajı veya araç sonuçları). */
export function lastContent(request: FakeRequest) {
  return request.body.contents.at(-1)!;
}

/** Son kullanıcı metnindeki bir dosyanın içeriği ("===== FILE: ad ... =====" bloğu). */
export function fileFromPrompt(request: FakeRequest, name: string): string | null {
  const text = request.body.contents
    .flatMap((c) => c.parts)
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .reverse()
    .find((t) => t.includes(`===== FILE: ${name}`));
  if (!text) return null;
  const match = new RegExp(`===== FILE: ${name.replace('.', '\\.')}[^\\n]*=====\\n([\\s\\S]*?)\\n===== END FILE: `).exec(text);
  return match ? match[1]! : null;
}

/**
 * Tarayıcıda denemek için örnek senaryo: düşünür, main.py'ye bir satır ekler (write_file), programı çalıştırır
 * (run_program) ve sonucu Markdown ile anlatır. İkinci çağrıda ilk çağrının imzası geri gelmediyse bunu söyler.
 */
export const demoScript: FakeScript = (request) => {
  const last = lastContent(request);
  const response = last.parts.find((p) => p.functionResponse)?.functionResponse as { name?: string; response?: Record<string, unknown> } | undefined;

  if (!response) {
    const main = fileFromPrompt(request, 'main.py') ?? '';
    const updated = main.includes('plt.legend()')
      ? main.replace('plt.legend()', 'plt.plot(x, x * x / 10, label="x²/10")\nplt.legend()')
      : main + '\n# Yapay zekâ tarafından eklendi\nprint("Merhaba!")';
    return {
      chunks: [
        parts({ text: 'Kullanıcı grafiğe yeni bir eğri eklememi istiyor. ', thought: true }),
        parts({ text: 'Önce **main.py** dosyasını değiştirip sonra çalıştıracağım.', thought: true }),
        parts({ functionCall: { name: 'write_file', args: { name: 'main.py', content: updated } }, thoughtSignature: 'imza-1' }),
        usage(1200, 80, 40),
      ],
    };
  }

  if (response.name === 'write_file') {
    const signed = request.body.contents.some((c) => c.role === 'model' && c.parts.some((p) => p.thoughtSignature === 'imza-1'));
    if (!signed) return { chunks: [parts({ text: 'HATA: düşünce imzası geri gönderilmedi.' }), usage(1300, 10)] };
    return {
      chunks: [
        parts({ functionCall: { name: 'run_program', args: { stdin: '' } }, thoughtSignature: 'imza-2' }),
        usage(1300, 20),
      ],
    };
  }

  const result = response.response ?? {};
  return {
    chunks: [
      parts({ text: '## Ne değişti?\n\n' }),
      parts({ text: '- `plt.plot(x, x * x / 10)` satırını ekledim.\n- Program **hatasız** çalıştı ' }),
      parts({ text: `(çıkış kodu ${String(result.exitCode)}, ${String(result.figures ?? 0)} grafik).\n\n` }),
      parts({ text: '```python\nplt.plot(x, x * x / 10, label="x²/10")\n```\n' }),
      finish(),
      usage(1500, 120),
    ],
  };
};
