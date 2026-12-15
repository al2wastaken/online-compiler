import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Testler için sahte OpenAI uyumlu sunucu (Groq / Cerebras: POST /chat/completions, stream: true). Gerçek API'ye
 * gitmeden istek gövdesi (mesaj çevirisi, araçlar, düşünme ayarları) ve akışın okunması denenir.
 */
export interface FakeOpenAiRequest {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test: istek gövdesi esnek okunur
  body: Record<string, any>;
  authorization: string | undefined;
}

export type FakeOpenAiResponse = { chunks: object[] } | { status: number };
export type FakeOpenAiScript = (request: FakeOpenAiRequest, index: number) => FakeOpenAiResponse;

export interface FakeOpenAi {
  url: string;
  requests: FakeOpenAiRequest[];
  close(): Promise<void>;
}

export async function startFakeOpenAi(script: FakeOpenAiScript): Promise<FakeOpenAi> {
  const requests: FakeOpenAiRequest[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (raw += chunk));
    req.on('end', async () => {
      if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
        res.writeHead(404).end();
        return;
      }
      const request: FakeOpenAiRequest = { body: JSON.parse(raw), authorization: req.headers.authorization };
      requests.push(request);
      const response = script(request, requests.length - 1);
      if ('status' in response) {
        res.writeHead(response.status, { 'Content-Type': 'application/json' }).end('{"error":{"message":"sahte hata"}}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const chunk of response.chunks) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        await new Promise((resolve) => setTimeout(resolve, 3));
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/openai/v1/`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ---- Parça yardımcıları ----------------------------------------------------------------------------------

export const delta = (value: object, finish: string | null = null) => ({ choices: [{ index: 0, delta: value, finish_reason: finish }] });

/** Groq son parçada kullanımı x_groq.usage içinde verir. */
export const groqUsage = (prompt: number, completion: number, reasoning = 0) => ({
  choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  x_groq: { usage: { prompt_tokens: prompt, completion_tokens: completion, completion_tokens_details: { reasoning_tokens: reasoning } } },
});
