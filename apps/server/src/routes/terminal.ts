import { MAX_DATABASE_BYTES, isNotes, isSql, validateWorkspace } from '@oc/shared';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import type { AppContext } from '../context';
import { InteractiveSession } from '../runner/interactive';
import type { RunResult } from '../runner/types';
import { filesSchema } from './workspaces';

const START_TIMEOUT_MS = 30_000;

const startMessage = z.object({
  type: z.literal('start'),
  languageId: z.number().int(),
  files: filesSchema,
  // SQL çalışma ortamları: çalıştırılacak .sql dosyası ve veritabanı (base64 SQLite dosyası)
  entry: z.string().max(200).optional(),
  database: z
    .string()
    .max(Math.ceil(MAX_DATABASE_BYTES / 3) * 4)
    .optional(),
});
const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('input'), data: z.string() }),
  z.object({ type: z.literal('eof') }),
  z.object({ type: z.literal('stop') }),
]);

/**
 * Tarayıcıdaki terminal ile konteynerde çalışan program arasındaki WebSocket (eski Terminal.ashx). Her "Çalıştır"
 * yeni bir bağlantı açar; program bitince bağlantı kapanır. Mesajlar JSON'dır:
 *   Tarayıcı → sunucu:
 *     {"type":"start","languageId":1,"files":[{"name":"main.py","content":"..."}]}   ilk mesaj
 *       SQL'de ayrıca "entry" (açık .sql dosyası) ve "database" (base64 SQLite dosyası) gelir
 *     {"type":"input","data":"Ayşe\n"} · {"type":"eof"} (Ctrl+D) · {"type":"stop"}
 *   Sunucu → tarayıcı:
 *     {"type":"status","text":"Derleniyor…"} · {"type":"compile","output":"...","failed":false}
 *     {"type":"out","data":"..."} · {"type":"err","data":"..."} · {"type":"notice","text":"..."}
 *     {"type":"image","data":"<base64 PNG>"} · {"type":"result",...} (son) · {"type":"error","message":"..."} (son)
 *     {"type":"database","data":"<base64>"} SQL'de veritabanı değiştiyse, result'tan önce (tarayıcı saklar)
 *
 * Güvenlik: Origin sitenin kendisi olmalı (başka bir site kullanıcının çereziyle bağlantı açamasın). Aynı
 * kullanıcı / IP'den aynı anda en fazla MAX_SESSIONS_PER_CLIENT oturum: girdi bekleyen bir program konteyner yerini
 * 60 sn tutar; tek kişi birkaç sekmeden bütün yerleri doldurup siteyi herkese kapatamasın.
 */
export function terminalRoutes(ctx: AppContext): FastifyPluginAsync {
  const allowedOrigin = new URL(ctx.config.PUBLIC_URL).origin;
  const activeSessions = new Map<string, number>();

  async function checkOrigin(request: FastifyRequest, reply: FastifyReply) {
    if (request.headers.origin !== allowedOrigin)
      return reply.status(403).send({ error: 'İstek reddedildi.', code: 'csrf' });
  }

  return async (app) => {
    app.get('/terminal', { websocket: true, preValidation: checkOrigin }, (socket, request) => {
      void runSession(socket, request);
    });
  };

  async function runSession(socket: WebSocket, request: FastifyRequest): Promise<void> {
    const send = (message: object) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
    };
    const fail = (message: string) => send({ type: 'error', message });
    const clientKey = request.user ? `user:${request.user.id}` : `ip:${request.ip}`;
    let slotTaken = false;
    // Oturum ve mesaj dinleyicisi bağlantı açılır açılmaz kurulur: ilk mesaj "start"tır; ondan sonra (doğrulama
    // sürerken bile) yazılan girdiler kaybolmaz, program başlayınca gönderilir.
    const session = new InteractiveSession({
      onStdout: (data) => send({ type: 'out', data }),
      onStderr: (data) => send({ type: 'err', data }),
      onStatus: (text) => send({ type: 'status', text }),
      onCompileFinished: (output, failed) => send({ type: 'compile', output, failed }),
    });
    let resolveStart: ((text: string | null) => void) | null = null;
    const startReceived = new Promise<string | null>((resolve) => {
      resolveStart = resolve;
      setTimeout(() => resolve(null), START_TIMEOUT_MS).unref();
    });
    let inputBytes = 0;
    let inputClosed = false;
    const maxInput = ctx.runner.settings.maxStdinBytes;
    socket.on('message', (data, isBinary) => {
      const text = isBinary ? '' : data.toString();
      if (resolveStart) {
        resolveStart(text);
        resolveStart = null;
        return;
      }
      const message = clientMessage.safeParse(parseJson(text));
      if (!message.success) return;
      if (message.data.type === 'input') {
        inputBytes += Buffer.byteLength(message.data.data, 'utf8');
        if (inputClosed || inputBytes > maxInput) {
          send({
            type: 'notice',
            text: `Girdi gönderilemedi (girdi kapatıldı veya ${maxInput / 1024} KB sınırı aşıldı).`,
          });
          return;
        }
        session.write(message.data.data);
      } else if (message.data.type === 'eof') {
        inputClosed = true;
        session.end();
      } else {
        session.stop();
      }
    });
    socket.on('close', () => {
      resolveStart?.(null);
      session.stop(); // sekme kapanırsa program da durur
    });

    try {
      const raw = await startReceived;
      if (raw === null || socket.readyState !== socket.OPEN) return;

      const count = (activeSessions.get(clientKey) ?? 0) + 1;
      if (count > ctx.config.MAX_SESSIONS_PER_CLIENT) {
        return fail(
          `Aynı anda yalnızca ${ctx.config.MAX_SESSIONS_PER_CLIENT} program çalıştırabilirsiniz. ` +
            'Başka bir sekmede çalışan programı durdurup tekrar deneyin.',
        );
      }
      activeSessions.set(clientKey, count);
      slotTaken = true;

      const start = startMessage.safeParse(parseJson(raw));
      if (!start.success) return fail('Geçersiz başlangıç mesajı.');
      // Dil bilgisi (imaj, dosya adı, komutlar) yalnızca veritabanından gelir; tarayıcıdan sadece kimlik alınır
      const language = await ctx.languages.getActive(start.data.languageId);
      if (!language) return fail('Geçerli bir dil seçin.');
      if (isNotes(language)) return fail("Not çalışma ortamları çalıştırılmaz.");
      const files = start.data.files;
      const filesError = validateWorkspace(language, files);
      if (filesError) return fail(filesError);
      if (!files.some((f) => f.content.trim().length > 0))
        return fail(isSql(language) ? 'Çalıştırılacak SQL yok.' : 'Çalıştırılacak kod yok.');
      const wait = ctx.limits.runs.tryAcquire(clientKey);
      if (wait) return fail(`Çok sık çalıştırıyorsunuz. ${Math.ceil(wait / 1000)} saniye sonra tekrar deneyin.`);

      if (socket.readyState !== socket.OPEN) return;
      ctx.activity.record({ userId: request.user?.id ?? null, ip: request.ip }, 'runs');
      const sql = isSql(language);
      const result = await ctx.runner.runInteractive(language, files, session, {
        entry: sql ? (start.data.entry ?? null) : null,
        database: sql && start.data.database ? Buffer.from(start.data.database, 'base64') : null,
      });
      if (result.systemError) {
        // Docker kapalı, imaj yok, sunucu meşgul gibi sistem hataları günlüğe de yazılır
        request.log.warn(`Kod çalıştırılamadı (${language.name}): ${result.systemError}`);
        return fail(result.systemError);
      }
      for (const image of result.images) send({ type: 'image', data: image });
      // Programın oluşturduğu/değiştirdiği dosyalar: tarayıcı "Uygula / Yok say" diye sorar
      if (result.writtenFiles.length) send({ type: 'files', files: result.writtenFiles });
      if (result.database) send({ type: 'database', data: result.database.toString('base64') });
      send({
        type: 'result',
        status: describeStatus(result),
        exitCode: result.exitCode,
        durationMs: result.durationMs,
        compileDurationMs: result.compileDurationMs,
        compileFailed: result.compileFailed,
        timedOut: result.timedOut,
        stopped: result.stopped,
        warnings: result.warnings,
      });
    } catch (error) {
      request.log.error({ err: error }, 'Terminal oturumunda beklenmeyen hata');
      fail('Bağlantıda beklenmeyen bir hata oluştu.');
    } finally {
      session.stop();
      if (slotTaken) {
        const left = (activeSessions.get(clientKey) ?? 1) - 1;
        if (left <= 0) activeSessions.delete(clientKey);
        else activeSessions.set(clientKey, left);
      }
      if (socket.readyState === socket.OPEN) socket.close(1000);
    }
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Sonucun kısa açıklaması (terminaldeki durum etiketi). */
function describeStatus(result: RunResult): string {
  if (result.compileFailed) return 'Derleme hatası';
  if (result.stopped) return 'Durduruldu';
  if (result.timedOut) return 'Zaman aşımı';
  if (result.exitCode === 0) return 'Başarılı';
  return `Hata (çıkış kodu ${result.exitCode ?? '-'})`;
}
