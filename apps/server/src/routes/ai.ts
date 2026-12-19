import { MAX_DATABASE_BYTES, isSql, validateWorkspace } from '@oc/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ChatAgent, limitMessage, type AiService } from '../ai/agent';
import { ConversationRepository, userMessage, type ChatMessage } from '../ai/conversations';
import type { ChatClient } from '../ai/client';
import { GeminiClient } from '../ai/gemini';
import { OpenAiCompatibleClient } from '../ai/openai-compatible';
import { ChatJob, ChatJobs } from '../ai/jobs';
import { parseModels, type AiModel, type AiProvider } from '../ai/models';
import { AiUsageRepository, formatDuration, identityError, identityFromRequest, type AiIdentity } from '../ai/quota';
import type { Config } from '../config';
import type { AppContext } from '../context';
import { requireVerifiedUser } from '../http/auth';
import { badRequest, notFound, tooMany, unavailable } from '../http/errors';
import { checkDatabase } from '../runner/code-runner';
import { RateLimiter } from '../security/rate-limiter';
import { WorkspaceRepository } from '../services/workspaces';
import { filesSchema } from './workspaces';

export const MAX_MESSAGE_LENGTH = 4000;
/** ai_conversations.title sütunu varchar(100). */
const MAX_TITLE_LENGTH = 100;
// Misafirin gönderdiği geçmiş için sınırlar
const MAX_GUEST_HISTORY_MESSAGES = 60;
const MAX_GUEST_HISTORY_CHARS = 200_000;

/** Anahtarı ayarlanmış sağlayıcılar. */
function providerKeys(config: Config): Record<AiProvider, string | undefined> {
  return {
    gemini: config.GEMINI_API_KEY,
    groq: config.GROQ_API_KEY,
    // Cloudflare'de jeton tek başına yetmez: adres hesap kimliğini içerir
    cloudflare: config.CLOUDFLARE_ACCOUNT_ID ? config.CLOUDFLARE_API_TOKEN : undefined,
  };
}

/** Kullanılabilen modeller: ayardaki sıra korunur, anahtarı olmayan sağlayıcının modelleri atlanır. */
export function availableModels(config: Config): AiModel[] {
  const keys = providerKeys(config);
  return parseModels(config.AI_MODELS).filter((m) => !!keys[m.provider]);
}

/** Anahtarı olan en az bir model varsa AI Chat açıktır; yoksa sekme gösterilmez. */
export function aiEnabled(config: Config): boolean {
  return availableModels(config).length > 0;
}

const idParams = z.object({ id: z.coerce.number().int().positive() });
const jobParams = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/) });
const sinceQuery = z.object({ since: z.coerce.number().int().min(0).max(10_000).default(0) });

const sendBody = z.object({
  /** Giriş yapılmışsa workspace'in sunucudaki kimliği. */
  workspaceId: z.number().int().positive().nullish(),
  conversationId: z.number().int().positive().nullish(),
  /** Yalnızca misafir: sohbet tarayıcıda durduğu için geçmiş her mesajla gelir. */
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string(),
        applied: z.boolean().nullish(),
        changes: z
          .array(z.object({ name: z.string().max(200), status: z.enum(['added', 'modified', 'deleted']) }))
          .max(100)
          .nullish(),
      }),
    )
    .max(1000)
    .nullish(),
  languageId: z.number().int().nullish(),
  activeFile: z.string().max(200).nullish(),
  files: filesSchema.optional().default([]),
  /** Yalnızca misafirin SQL çalışma ortamı: veritabanı tarayıcıda durduğu için base64 olarak gelir. */
  database: z
    .string()
    .max(Math.ceil(MAX_DATABASE_BYTES / 3) * 4)
    .nullish(),
  message: z.string().max(MAX_MESSAGE_LENGTH * 2),
  model: z.string().max(100).nullish(),
  fingerprint: z.string().max(10_000).nullish(),
});

/**
 * AI Chat uç noktaları (web: lib/ide/chat.svelte.ts).
 *
 *   POST   /api/ai/quota                        {fingerprint} → bütçe durumu ve seçilebilen modeller
 *   GET    /api/ai/workspaces/:id/conversations → workspace'in sohbetleri (giriş gerekli)
 *   GET    /api/ai/conversations/:id/messages   → sohbetin mesajları (giriş gerekli)
 *   DELETE /api/ai/conversations/:id            → sohbeti siler (giriş gerekli)
 *   PUT    /api/ai/messages/:id/applied         {applied} → önerilen değişiklik uygulandı/geri alındı (giriş gerekli)
 *   POST   /api/ai/send                         → {jobId, conversationId}; tur arka planda başlar
 *   GET    /api/ai/jobs/:id/events?since=N      → turun blokları, Server-Sent Events akışı
 *   GET    /api/ai/jobs/:id?since=N             → aynı bilgi tek seferde (akış kurulamazsa)
 *   POST   /api/ai/jobs/:id/cancel              → turu durdurur
 *
 * Giriş yapmış kullanıcının sohbetleri veritabanında workspace'e bağlı saklanır. Misafirin workspace'i tarayıcıda
 * olduğu için sohbeti de tarayıcıdadır; geçmişi her mesajla birlikte gönderir.
 *
 * Güvenlik:
 *   - API anahtarı yalnızca sunucudadır; tarayıcıya asla gönderilmez.
 *   - Dil bilgisi veritabanından gelir; dosyalar WorkspaceRules ile doğrulanır. Agent'ın yazdığı dosyalar da.
 *   - Agent'ın çalıştırdığı kod, "Çalıştır" ile aynı Docker sandbox'ında (CodeRunner) çalışır.
 *   - Bütçe token'a göredir (ai/models.ts costUnits): son AI_WINDOW_HOURS saatte kullanıcı AI_USER_BUDGET, misafir
 *     AI_GUEST_BUDGET birim (IP, parmak izi veya cihaz çerezinden biri eşleşirse ortak sayılır). Ayrıca dakikada
 *     AI_RATE_LIMIT_PER_MINUTE mesaj ve kullanıcı başına aynı anda tek tur.
 *   - Sohbet ve mesaj sorguları sahipliği workspaces.user_id ile kontrol eder.
 */
export function aiRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const config = ctx.config;
  const models = availableModels(config);
  const enabled = models.length > 0;
  const keys = providerKeys(config);
  const timeout = config.GEMINI_TIMEOUT_SECONDS;
  const clients: Partial<Record<AiProvider, ChatClient>> = {};
  if (keys.gemini) clients.gemini = new GeminiClient(keys.gemini, timeout, ctx.log, config.GEMINI_BASE_URL);
  if (keys.groq) {
    clients.groq = new OpenAiCompatibleClient('Groq', 'GROQ_API_KEY', keys.groq, config.GROQ_BASE_URL, timeout, ctx.log);
  }
  if (keys.cloudflare) {
    const baseUrl =
      config.CLOUDFLARE_BASE_URL ?? `https://api.cloudflare.com/client/v4/accounts/${config.CLOUDFLARE_ACCOUNT_ID}/ai/v1/`;
    clients.cloudflare = new OpenAiCompatibleClient('Cloudflare', 'CLOUDFLARE_API_TOKEN', keys.cloudflare, baseUrl, timeout, ctx.log);
  }
  const usage = new AiUsageRepository(ctx.db, config.AI_WINDOW_HOURS, config.AI_USER_BUDGET, config.AI_GUEST_BUDGET);
  const service: AiService = {
    clients,
    models,
    usage,
    runner: ctx.runner,
    windowHours: config.AI_WINDOW_HOURS,
    maxStepsPerTurn: config.AI_MAX_STEPS_PER_TURN,
    maxRunsPerTurn: config.AI_MAX_RUNS_PER_TURN,
    historyTokens: config.AI_HISTORY_TOKENS,
    thinkingLevel: config.AI_THINKING_LEVEL,
  };
  const conversations = new ConversationRepository(ctx.db);
  const workspaceRepository = new WorkspaceRepository(ctx.db);
  const jobs = new ChatJobs();
  const limiter = new RateLimiter(config.AI_RATE_LIMIT_PER_MINUTE, 60_000);
  const secureCookie = new URL(config.PUBLIC_URL).protocol === 'https:';

  const findModel = (id: string | null | undefined): AiModel | null => models.find((m) => m.id === id) ?? null;

  async function quotaJson(identity: AiIdentity) {
    const status = await usage.status(identity);
    const exhausted = status.remaining <= 0;
    return {
      loggedIn: identity.userId !== null,
      budget: status.budget,
      used: status.used,
      percentUsed: status.percentUsed,
      windowHours: config.AI_WINDOW_HOURS,
      resetSeconds: status.resetSeconds,
      resetText: status.resetSeconds > 0 ? formatDuration(status.resetSeconds) : null,
      guestBudget: config.AI_GUEST_BUDGET,
      userBudget: config.AI_USER_BUDGET,
      code: exhausted ? (identity.userId === null ? 'guest_budget' : 'user_budget') : null,
      message: exhausted ? limitMessage(service, identity, status) : null,
      // provider: modelin geldiği servis (menüde seçilemeyen etiket), owner: modeli geliştiren şirket (logo)
      models: models.map((m) => ({ id: m.id, label: m.label, weight: m.weight, provider: m.provider, owner: m.owner })),
    };
  }

  function messageJson(m: ChatMessage) {
    return {
      id: m.id,
      role: m.role,
      text: m.text,
      thought: m.thought,
      steps: m.steps,
      changes: m.changes,
      proposedWorkspace: m.proposedWorkspace ?? null,
      applied: m.applied,
      model: m.model,
      modelLabel: m.model ? (findModel(m.model)?.label ?? m.model) : null,
      tokens: { input: m.inputTokens, output: m.outputTokens, thoughts: m.thoughtTokens, units: m.units },
      date: m.date ? m.date.toISOString() : null,
    };
  }

  function titleFrom(message: string): string {
    const title = message.replace(/\s+/g, ' ').trim();
    return title.length <= 60 ? title : title.slice(0, 59) + '…';
  }

  return async (app) => {
    app.addHook('onRequest', async () => {
      if (!enabled) throw unavailable('Yapay zekâ özelliği kapalı: sunucuda yapay zekâ API anahtarı veya model ayarı yok.');
    });
    // Sunucu kapanırken süren turlar durdurulur (kayıtları yarım kalmasın diye agent "Durdur" gibi bitirir)
    app.addHook('onClose', async () => jobs.cancelAll());

    // ---- Bütçe -----------------------------------------------------------------------------------------

    app.post('/quota', { schema: { body: z.object({ fingerprint: z.string().max(10_000).nullish() }) } }, async (request, reply) => {
      const identity = identityFromRequest(request, reply, request.body.fingerprint, secureCookie);
      const error = identityError(identity);
      if (error) throw badRequest(error);
      return quotaJson(identity);
    });

    // ---- Sohbetler (giriş yapmış kullanıcı) ------------------------------------------------------------

    const listQuery = z.object({
      scope: z.enum(['workspace', 'all', 'general']).default('workspace'),
      workspaceId: z.coerce.number().int().positive().optional(),
      q: z.string().max(200).optional(),
      before: z.string().max(40).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    });

    app.get('/conversations', { schema: { querystring: listQuery } }, async (request) => {
      const user = requireVerifiedUser(request);
      const { scope, workspaceId, q, before, limit } = request.query;
      if (scope === 'workspace') {
        if (!workspaceId || !(await conversations.ownsWorkspace(user.id, workspaceId))) {
          throw notFound('Çalışma ortamı bulunamadı.');
        }
      }
      let beforeDate: Date | undefined;
      if (before) {
        const parsed = new Date(before);
        if (Number.isNaN(parsed.getTime())) throw badRequest('Geçersiz tarih filtresi.');
        beforeDate = parsed;
      }
      return conversations.listFiltered(user.id, { scope, workspaceId, q, before: beforeDate, limit });
    });

    app.get('/workspaces/:id/conversations', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      if (!(await conversations.ownsWorkspace(user.id, request.params.id))) throw notFound('Çalışma ortamı bulunamadı.');
      return { conversations: await conversations.list(user.id, request.params.id) };
    });

    app.put(
      '/conversations/:id',
      {
        schema: {
          params: idParams,
          body: z.object({
            title: z.string().max(MAX_TITLE_LENGTH).optional(),
            pinned: z.boolean().optional(),
          }),
        },
      },
      async (request) => {
        const user = requireVerifiedUser(request);
        const title = request.body.title !== undefined ? request.body.title.trim() : undefined;
        if (title !== undefined && !title) throw badRequest('Başlık boş olamaz.');
        if (!(await conversations.update(user.id, request.params.id, { title, pinned: request.body.pinned }))) {
          throw notFound('Sohbet bulunamadı.');
        }
        return { ok: true };
      },
    );

    app.put(
      '/conversations/:id/workspace',
      { schema: { params: idParams, body: z.object({ workspaceId: z.number().int().positive() }) } },
      async (request) => {
        const user = requireVerifiedUser(request);
        if (!(await conversations.attachWorkspace(user.id, request.params.id, request.body.workspaceId))) {
          throw notFound('Sohbet veya çalışma ortamı bulunamadı.');
        }
        return { ok: true };
      },
    );

    app.post(
      '/conversations/:id/truncate',
      { schema: { params: idParams, body: z.object({ fromMessageId: z.number().int().positive() }) } },
      async (request) => {
        const user = requireVerifiedUser(request);
        if (!(await conversations.truncateFrom(user.id, request.params.id, request.body.fromMessageId))) {
          throw notFound('Sohbet bulunamadı.');
        }
        return { ok: true };
      },
    );

    /** Misafirken tarayıcıda tutulan sohbetleri hesaba aktarılan workspace'in altına ekler. */
    const importConversationsBody = z.object({
      conversations: z
        .array(
          z.object({
            title: z.string().max(200),
            updated: z.string().max(40).nullish(),
            messages: z
              .array(
                z.object({
                  role: z.enum(['user', 'model']),
                  text: z.string().max(50_000),
                  thought: z.string().max(50_000).nullish(),
                  applied: z.boolean().nullish(),
                  date: z.string().max(40).nullish(),
                }),
              )
              .max(MAX_GUEST_HISTORY_MESSAGES),
          }),
        )
        .max(10),
    });

    app.post(
      '/workspaces/:id/conversations/import',
      { bodyLimit: 512 * 1024, schema: { params: idParams, body: importConversationsBody } },
      async (request) => {
        const user = requireVerifiedUser(request);
        if (!(await conversations.ownsWorkspace(user.id, request.params.id))) throw notFound('Çalışma ortamı bulunamadı.');
        const parseDate = (s: string | null | undefined) => {
          if (!s) return undefined;
          const d = new Date(s);
          return Number.isNaN(d.getTime()) ? undefined : d;
        };
        const items = request.body.conversations.map((c) => ({
          title: c.title.trim() || 'Sohbet',
          updated: parseDate(c.updated),
          messages: c.messages.map((m) => ({
            role: m.role,
            text: m.text,
            thought: m.thought ?? null,
            applied: m.applied ?? null,
            date: parseDate(m.date),
          })),
        }));
        const imported = await conversations.importConversations(user.id, request.params.id, items);
        return { imported };
      },
    );

    app.get('/conversations/:id/messages', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      if ((await conversations.conversationInfo(user.id, request.params.id)) === null) throw notFound('Sohbet bulunamadı.');
      const list = await conversations.messages(user.id, request.params.id);
      return { messages: list.map(messageJson) };
    });

    app.delete('/conversations/:id', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      if (!(await conversations.delete(user.id, request.params.id))) throw notFound('Sohbet bulunamadı.');
      return { ok: true };
    });

    app.put(
      '/messages/:id/applied',
      { schema: { params: idParams, body: z.object({ applied: z.boolean() }) } },
      async (request) => {
        const user = requireVerifiedUser(request);
        if (!(await conversations.setApplied(user.id, request.params.id, request.body.applied))) {
          throw notFound('Mesaj bulunamadı.');
        }
        return { ok: true };
      },
    );

    // ---- Mesaj gönderme ve tur -------------------------------------------------------------------------

    const sendBodyLimit = 512 * 1024 + Math.ceil(MAX_DATABASE_BYTES / 3) * 4;
    app.post('/send', { bodyLimit: sendBodyLimit, schema: { body: sendBody } }, async (request, reply) => {
      const body = request.body;
      if (request.user) requireVerifiedUser(request);

      // 1) Dil ve dosyalar: workspace modunda veritabanındaki dil + WorkspaceRules; genel modda (languageId boş) yalnızca etkin diller
      const generalMode = body.languageId === null || body.languageId === undefined;
      let language = null;
      let availableLanguages = undefined;
      let activeFile: string | null = null;
      if (generalMode) {
        availableLanguages = await ctx.languages.list();
      } else {
        language = await ctx.languages.getActive(body.languageId);
        if (!language) throw badRequest('Geçerli bir dil seçin.');
        const validation = validateWorkspace(language, body.files);
        if (validation) throw badRequest(validation);
        activeFile = body.files.some((f) => f.name === body.activeFile) ? body.activeFile! : null;
      }

      const message = body.message.trim();
      if (!message) throw badRequest('Bir mesaj yazın.');
      if (message.length > MAX_MESSAGE_LENGTH) throw badRequest(`Mesaj en fazla ${MAX_MESSAGE_LENGTH} karakter olabilir.`);
      const model = findModel(body.model) ?? models[0]!;

      // 2) Kimlik, aynı anda tek tur, dakikalık sınır ve bütçe
      const identity = identityFromRequest(request, reply, body.fingerprint, secureCookie);
      const error = identityError(identity);
      if (error) throw badRequest(error);
      if (jobs.hasRunning(identity.userId, request.ip)) {
        throw tooMany('Önceki mesajınızın cevabı hâlâ yazılıyor. Bitmesini bekleyin veya durdurun.');
      }
      const wait = limiter.tryAcquire(identity.userId !== null ? `user:${identity.userId}` : `ip:${identity.ip}`);
      if (wait) throw tooMany(`Çok sık mesaj gönderdiniz. ${Math.ceil(wait / 1000)} saniye sonra tekrar deneyin.`);
      const status = await usage.status(identity);
      if (status.remaining <= 0) {
        throw tooMany(limitMessage(service, identity, status), identity.userId === null ? 'guest_budget' : 'user_budget');
      }
      ctx.activity.record({ userId: identity.userId, ip: request.ip }, 'ai_messages');

      // 3) Sohbet ve geçmiş: giriş yapmışsa veritabanından, misafirse istekten
      let history: ChatMessage[];
      let conversationId: number | null = null;
      if (identity.userId !== null) {
        if (generalMode) {
          if (body.conversationId) {
            const info = await conversations.conversationInfo(identity.userId, body.conversationId);
            if (!info || info.workspaceId !== null) throw notFound('Sohbet bulunamadı.');
            conversationId = body.conversationId;
            history = await conversations.messages(identity.userId, conversationId);
          } else {
            conversationId = await conversations.create(identity.userId, null, titleFrom(message));
            history = [];
          }
        } else {
          const workspaceId = body.workspaceId;
          if (!workspaceId || !(await conversations.ownsWorkspace(identity.userId, workspaceId))) {
            throw badRequest('Çalışma ortamı henüz kaydedilmedi. Birkaç saniye sonra tekrar deneyin.');
          }
          if (body.conversationId) {
            const info = await conversations.conversationInfo(identity.userId, body.conversationId);
            if (!info || info.workspaceId !== workspaceId) throw notFound('Sohbet bulunamadı.');
            conversationId = body.conversationId;
            history = await conversations.messages(identity.userId, conversationId);
          } else {
            conversationId = await conversations.create(identity.userId, workspaceId, titleFrom(message));
            history = [];
          }
        }
        await conversations.addMessage(conversationId, userMessage(message));
      } else {
        history = readGuestHistory(body.history ?? []);
      }

      // SQL çalışma ortamı: run_sql veritabanının kopyasında çalışır (üyede sunucudaki, misafirde istekteki)
      let database: Buffer | null = null;
      if (isSql(language)) {
        if (identity.userId !== null && body.workspaceId)
          database = await workspaceRepository.getDatabase(identity.userId, body.workspaceId);
        else if (body.database) database = Buffer.from(body.database, 'base64');
        const databaseError = checkDatabase(database);
        if (databaseError) throw badRequest(databaseError);
      }

      // 4) Turu arka planda başlat; bitince model mesajı kaydedilir
      const job = new ChatJob(identity.userId, request.ip);
      const agent = new ChatAgent(
        service,
        {
          language,
          availableLanguages,
          files: generalMode ? [] : body.files,
          activeFile,
          database,
          message,
          history,
          preferred: model,
          identity,
        },
        job,
      );
      const savedConversation = conversationId;
      jobs.start(
        job,
        async () => {
          const answer = await agent.run();
          if (savedConversation !== null) answer.id = await conversations.addMessage(savedConversation, answer);
          const result = { ...messageJson(answer), quota: await quotaJson(identity) };
          job.finish(job.cancelRequested ? 'cancelled' : 'done', result);
        },
        (err) => ctx.log.error({ err }, 'AI Chat turu beklenmeyen bir hatayla bitti'),
      );
      return { jobId: job.id, conversationId };
    });

    /** Turun yeni blokları (ve bittiyse sonucu), tek seferde. */
    app.get('/jobs/:id', { schema: { params: jobParams, querystring: sinceQuery } }, async (request) => {
      const job = jobs.find(request.params.id, request.user?.id ?? null);
      if (!job) throw notFound('Cevap bulunamadı (sunucu yeniden başlamış olabilir).');
      return job.snapshot(request.query.since);
    });

    /**
     * Turun blokları canlı akış olarak (Server-Sent Events). Her değişiklikte (en fazla ~8 kez/sn) bir "data:" satırı
     * gider; Cloudflare boşta bağlantıyı kesmesin diye 15 sn'de bir yorum satırı yazılır. Tur bitince akış kapanır.
     */
    app.get('/jobs/:id/events', { schema: { params: jobParams, querystring: sinceQuery } }, async (request, reply) => {
      const job = jobs.find(request.params.id, request.user?.id ?? null);
      if (!job) throw notFound('Cevap bulunamadı (sunucu yeniden başlamış olabilir).');

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Accel-Buffering': 'no',
      });
      let since = request.query.since;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let closed = false;

      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(ping);
        if (timer) clearTimeout(timer);
        raw.end();
      };
      const send = () => {
        timer = null;
        if (closed) return;
        const snapshot = job.snapshot(since);
        since = job.blockCount;
        raw.write(`data: ${JSON.stringify(snapshot)}\n\n`);
        if (snapshot.state !== 'running') close();
      };
      const unsubscribe = job.subscribe(() => {
        if (!timer && !closed) timer = setTimeout(send, 120);
      });
      const ping = setInterval(() => raw.write(': ping\n\n'), 15_000);
      request.raw.on('close', close);
      send();
    });

    app.post('/jobs/:id/cancel', { schema: { params: jobParams } }, async (request) => {
      jobs.find(request.params.id, request.user?.id ?? null)?.requestCancel();
      return { ok: true };
    });
  };
}

/**
 * Misafirin gönderdiği geçmiş: yalnızca kendi bağlamını etkiler; yine de boyutu sınırlanır (bütçeyi ve isteği
 * şişirmesin). En son MAX_GUEST_HISTORY_MESSAGES mesaj alınır.
 */
function readGuestHistory(items: z.infer<typeof sendBody>['history'] & object): ChatMessage[] {
  const recent = items.slice(-MAX_GUEST_HISTORY_MESSAGES);
  let chars = 0;
  return recent.map((item) => {
    chars += item.text.length;
    if (chars > MAX_GUEST_HISTORY_CHARS) throw badRequest('Sohbet geçmişi çok uzun; yeni bir sohbet başlatın.');
    return {
      ...userMessage(item.text),
      role: item.role,
      applied: item.applied ?? null,
      changes: item.role === 'model' && item.changes?.length ? item.changes : null,
    };
  });
}
