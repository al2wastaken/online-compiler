import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createTestApp, ORIGIN, type TestApp } from '../api/helpers';
import { createRunner } from './helpers';

/** Terminal WebSocket'i uçtan uca: gerçek sunucu (dinleyen port) + gerçek konteyner. */
let t: TestApp;
let url: string;
beforeAll(async () => {
  t = await createTestApp({}, createRunner());
  await t.app.listen({ host: '127.0.0.1', port: 0 });
  url = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/ws/terminal`;
});
afterAll(async () => {
  await t?.ctx.runner.close();
  await t?.close();
});

interface Message {
  type: string;
  [key: string]: unknown;
}

/** Bağlanır, start mesajını gönderir; her mesajda onMessage çağrılır, bağlantı kapanınca bütün mesajları döndürür. */
function session(start: object, onMessage?: (m: Message, ws: WebSocket) => void, origin = ORIGIN): Promise<Message[]> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { origin } });
    const messages: Message[] = [];
    ws.on('open', () => ws.send(JSON.stringify(start)));
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString()) as Message;
      messages.push(m);
      onMessage?.(m, ws);
    });
    ws.on('close', () => resolve(messages));
    ws.on('error', reject);
    ws.on('unexpected-response', (_req, res) => resolve([{ type: 'http', status: res.statusCode }]));
  });
}

const python = (code: string) => ({ type: 'start', languageId: 1, files: [{ name: 'main.py', content: code }] });
const output = (messages: Message[]) => messages.filter((m) => m.type === 'out').map((m) => m.data).join('');

describe('terminal WebSocket', () => {
  it('soru-cevap: girdi programa gider, çıktı akar, sonuç gelir', async () => {
    const messages = await session(python('ad = input("Adın? ")\nprint("Merhaba " + ad)'), (m, ws) => {
      if (m.type === 'out' && String(m.data).includes('Adın?')) ws.send(JSON.stringify({ type: 'input', data: 'Ayşe\n' }));
    });
    expect(output(messages)).toContain('Merhaba Ayşe');
    expect(messages.at(-1)).toMatchObject({ type: 'result', status: 'Başarılı', exitCode: 0 });
  });

  it('başlamadan yazılan girdi kaybolmaz', async () => {
    const messages = await new Promise<Message[]>((resolve, reject) => {
      const ws = new WebSocket(url, { headers: { origin: ORIGIN } });
      const all: Message[] = [];
      ws.on('open', () => {
        ws.send(JSON.stringify(python('print(input() * 2)')));
        ws.send(JSON.stringify({ type: 'input', data: 'ab\n' }));
      });
      ws.on('message', (d) => all.push(JSON.parse(d.toString())));
      ws.on('close', () => resolve(all));
      ws.on('error', reject);
    });
    expect(output(messages)).toContain('abab');
  });

  it('durdur', async () => {
    const messages = await session(python('import time\nprint("basladi", flush=True)\ntime.sleep(30)'), (m, ws) => {
      if (m.type === 'out') ws.send(JSON.stringify({ type: 'stop' }));
    });
    expect(messages.at(-1)).toMatchObject({ type: 'result', status: 'Durduruldu' });
  });

  it('matplotlib figürü image mesajı olarak gelir', async () => {
    const messages = await session(python('import matplotlib.pyplot as plt\nplt.plot([1,2,3])\nplt.show()'));
    const image = messages.find((m) => m.type === 'image');
    expect(Buffer.from(String(image?.data), 'base64').subarray(1, 4).toString()).toBe('PNG');
  });

  it('başka siteden bağlantı reddedilir', async () => {
    const messages = await session(python('print(1)'), undefined, 'https://kotu.example');
    expect(messages).toEqual([{ type: 'http', status: 403 }]);
  });

  it('geçersiz başlangıç, dil ve dosyalar', async () => {
    expect((await session({ type: 'x' })).at(-1)).toMatchObject({ type: 'error', message: 'Geçersiz başlangıç mesajı.' });
    expect((await session({ ...python('print(1)'), languageId: 99 })).at(-1)).toMatchObject({ message: 'Geçerli bir dil seçin.' });
    const traversal = { type: 'start', languageId: 1, files: [{ name: '../main.py', content: 'print(1)' }] };
    expect((await session(traversal)).at(-1)).toMatchObject({ type: 'error' });
    expect((await session(python('   '))).at(-1)).toMatchObject({ message: 'Çalıştırılacak kod yok.' });
  });

  it('aynı istemciden ikinci eşzamanlı oturum reddedilir', async () => {
    let second: Promise<Message[]> | null = null;
    const first = session(python('import time\nprint("hazir", flush=True)\ntime.sleep(30)'), (m, ws) => {
      if (m.type === 'out' && !second) {
        second = session(python('print(2)'));
        void second.then(() => ws.send(JSON.stringify({ type: 'stop' })));
      }
    });
    await first;
    const messages = await second!;
    expect(messages.at(-1)).toMatchObject({ type: 'error' });
    expect(String(messages.at(-1)!.message)).toMatch(/Aynı anda yalnızca 1 program/);
  });
});
