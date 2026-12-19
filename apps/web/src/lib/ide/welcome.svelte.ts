/**
 * Karşılama ekranı ve workspace'e bağlı olmayan genel AI sohbeti.
 *   - Karşılama ekranı her açılışta açılır (welcome.open = true); IDE arka planda durumunu korur.
 *   - Genel sohbette AI yalnızca create_workspace aracını kullanabilir (run_program yok).
 *   - Kullanıcı onay kartından "Workspace'i oluştur" deyince workspace açılır, sohbet o workspace'e taşınır ve IDE açılır.
 */
import { api, errorText } from '../api.ts';
import { session } from '../session.svelte.ts';
import { chat, titleFrom, type ChatBlock, type ChatMessage, type Conversation, type Quota } from './chat.svelte.ts';
import { dock } from './dock/dock.svelte.ts';
import { fingerprint } from './fingerprint.ts';
import { notify, storage } from './ui.svelte.ts';
import { workspaces } from './workspaces.svelte.ts';

export const welcome = $state({ open: true });

export function openWelcome(): void {
  welcome.open = true;
}

export function openIde(): void {
  welcome.open = false;
}

interface GeneralJob {
  id: string | null;
  blocks: ChatBlock[];
  conversationId: number | string | null;
  stream: AbortController;
}

interface Snapshot {
  state: 'running' | 'done' | 'failed' | 'cancelled';
  offset: number;
  blocks: ChatBlock[];
  error?: string;
  result?: ChatMessage;
}

const GUEST_GENERAL_KEY = 'oc-chat:genel';
const MAX_GUEST_GENERAL = 10;
const RETRY_MS = 1500;

function loadGuestGeneral(): Conversation[] {
  try {
    const parsed = JSON.parse(storage.get(GUEST_GENERAL_KEY) ?? 'null') as { conversations?: Conversation[] } | null;
    return Array.isArray(parsed?.conversations) ? parsed.conversations : [];
  } catch {
    return [];
  }
}

function saveGuestGeneral(list: Conversation[]): void {
  list = list.slice(0, MAX_GUEST_GENERAL);
  while (!storage.set(GUEST_GENERAL_KEY, JSON.stringify({ conversations: list })) && list.length > 1) list.pop();
}

function errorResult(text: string, blocks: ChatBlock[]): ChatMessage {
  return { id: null, role: 'model', text: '⚠ ' + text, steps: [...blocks, { type: 'error', text }] };
}

class GeneralChatStore {
  conversations = $state<Conversation[]>([]);
  conversationId = $state<number | string | null>(null);
  messages = $state<ChatMessage[]>([]);
  draft = $state('');
  sendError = $state('');
  loadNotice = $state('');
  job = $state<GeneralJob | null>(null);
  creatingWorkspace = $state(false);

  get active(): boolean {
    return this.conversationId !== null || this.messages.length > 0 || this.job !== null;
  }

  get busy(): boolean {
    return this.job !== null;
  }

  async loadRecent(): Promise<void> {
    if (!chat.enabled) return;
    if (!session.user) {
      this.conversations = loadGuestGeneral();
      return;
    }
    try {
      const res = await api.get<{ conversations: Conversation[] }>('/api/ai/conversations?scope=general&limit=8');
      this.conversations = res.conversations;
    } catch {
      /* sessizce geç */
    }
  }

  reset(): void {
    this.job?.stream.abort();
    this.job = null;
    this.conversationId = null;
    this.messages = [];
    this.sendError = '';
    this.loadNotice = '';
  }

  async open(conv: Conversation): Promise<void> {
    this.reset();
    this.conversationId = conv.id;
    if (!session.user) {
      this.messages = loadGuestGeneral().find((c) => c.id === conv.id)?.messages ?? [];
      return;
    }
    this.loadNotice = 'Sohbet yükleniyor…';
    try {
      const res = await api.get<{ messages: ChatMessage[] }>(`/api/ai/conversations/${conv.id}/messages`);
      if (this.conversationId !== conv.id) return;
      this.messages = res.messages;
      this.loadNotice = '';
    } catch (error) {
      this.loadNotice = errorText(error);
    }
  }

  async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.job || chat.quota?.message) return;

    const userMsg: ChatMessage = { id: null, role: 'user', text, date: new Date().toISOString() };
    const history = this.messages.slice();
    this.draft = '';
    this.sendError = '';
    this.messages.push(userMsg);
    this.job = {
      id: null,
      blocks: [],
      conversationId: this.conversationId,
      stream: new AbortController(),
    };
    const job = this.job;

    try {
      const started = await api.post<{ jobId: string; conversationId: number | null }>('/api/ai/send', {
        workspaceId: null,
        conversationId: session.user ? this.conversationId : null,
        history: session.user ? undefined : history.map((m) => ({ role: m.role, text: m.text })),
        languageId: null,
        files: [],
        message: text,
        model: chat.model || null,
        fingerprint: fingerprint(),
      });
      job.id = started.jobId;
      if (session.user) {
        if (job.conversationId === null && started.conversationId) {
          job.conversationId = started.conversationId;
          this.conversationId = started.conversationId;
          this.conversations = [
            { id: started.conversationId, title: titleFrom(text), updated: new Date().toISOString() },
            ...this.conversations.filter((c) => c.id !== started.conversationId),
          ];
        }
      } else {
        this.saveGuestMessage(job, userMsg, text);
      }
      void this.follow(job);
    } catch (error) {
      const last = this.messages.at(-1);
      if (last?.role === 'user' && last.text === text) this.messages.pop();
      this.draft = text;
      this.job = null;
      this.sendError = errorText(error);
      void chat.loadQuota();
    }
  }

  private saveGuestMessage(owner: GeneralJob, message: ChatMessage, firstText?: string): void {
    const list = loadGuestGeneral();
    let conv = list.find((c) => c.id === owner.conversationId);
    if (!conv) {
      conv = { id: 'g' + Date.now().toString(36), title: titleFrom(firstText ?? message.text), updated: '', messages: [] };
      list.unshift(conv);
      owner.conversationId = conv.id;
      this.conversationId = conv.id;
    }
    (conv.messages ??= []).push(message);
    conv.updated = new Date().toISOString();
    list.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
    saveGuestGeneral(list);
    this.conversations = loadGuestGeneral();
  }

  private async follow(job: GeneralJob): Promise<void> {
    let failures = 0;
    while (this.job === job) {
      try {
        const response = await fetch(`/api/ai/jobs/${job.id}/events?since=${job.blocks.length}`, {
          credentials: 'same-origin',
          headers: { Accept: 'text/event-stream' },
          signal: job.stream.signal,
        });
        if (response.status === 404) {
          this.complete(job, errorResult('Cevap bulunamadı (sunucu yeniden başlamış olabilir).', job.blocks));
          return;
        }
        if (!response.ok || !response.body) throw new Error('akış açılamadı');
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          failures = 0;
          buffer += value;
          let end: number;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const event = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = event
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trimStart())
              .join('\n');
            if (!data) continue;
            const snapshot = JSON.parse(data) as Snapshot;
            job.blocks.splice(snapshot.offset, job.blocks.length - snapshot.offset, ...snapshot.blocks);
            if (snapshot.state !== 'running') {
              this.complete(job, snapshot.result ?? errorResult(snapshot.error ?? 'Cevap alınamadı.', job.blocks));
              return;
            }
          }
        }
      } catch {
        if (job.stream.signal.aborted || this.job !== job) return;
      }
      if (++failures >= 5) {
        this.complete(job, errorResult('Yapay zekâ sunucusuyla bağlantı kurulamadı.', job.blocks));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }

  private complete(job: GeneralJob, result: ChatMessage): void {
    result.role = 'model';
    if (!session.user) {
      result.id = 'm' + Date.now().toString(36);
      const stored = { ...result };
      delete stored.quota;
      this.saveGuestMessage(job, stored);
    }
    this.job = null;
    if (this.conversationId === job.conversationId) this.messages.push(result);
    if (result.quota) chat.quota = result.quota as Quota;
    else void chat.loadQuota();
  }

  async stop(): Promise<void> {
    if (!this.job?.id) return;
    try {
      await api.post(`/api/ai/jobs/${this.job.id}/cancel`);
    } catch {
      /* yok say */
    }
  }

  /**
   * AI'ın önerdiği workspace'i tek tıkla oluşturur, sohbeti o workspace'e taşır ve IDE'yi açar.
   */
  async acceptWorkspace(message: ChatMessage): Promise<void> {
    const proposal = message.proposedWorkspace;
    if (!proposal || this.creatingWorkspace) return;
    this.creatingWorkspace = true;
    try {
      const ws = workspaces.createFromProposal(proposal);
      if (!ws) return;
      message.applied = true;
      const convId = this.conversationId;

      if (session.user) {
        const wsId = await workspaces.ensureSaved(ws.key);
        if (wsId && typeof convId === 'number') {
          await api.put(`/api/ai/conversations/${convId}/workspace`, { workspaceId: wsId });
          if (typeof message.id === 'number') {
            await api.put(`/api/ai/messages/${message.id}/applied`, { applied: true }).catch(() => {});
          }
          chat.openAfterAttach(ws, convId);
        }
      } else {
        // Misafir: oc-chat:genel içindeki sohbeti yeni workspace'in oc-chat:g-<uid> altına taşı
        const general = loadGuestGeneral();
        const found = general.find((c) => c.id === convId);
        if (found) {
          const rest = general.filter((c) => c.id !== convId);
          saveGuestGeneral(rest);
          this.conversations = rest;
          const targetKey = 'oc-chat:g-' + ws.uid;
          const moved: Conversation = {
            ...found,
            messages: (found.messages ?? []).map((m) => (m.id === message.id ? { ...m, applied: true } : m)),
            updated: new Date().toISOString(),
          };
          storage.set(targetKey, JSON.stringify({ conversations: [moved] }));
          storage.set('oc-chat-active:g-' + ws.uid, String(moved.id));
          chat.openAfterAttach(ws, moved.id);
        }
      }

      this.reset();
      openIde();
      dock.reveal('chat');
      notify(`"${ws.name}" çalışma ortamı oluşturuldu ve sohbet taşındı.`, 'success');
    } catch (error) {
      notify('Çalışma ortamı oluşturulamadı: ' + errorText(error), 'error');
    } finally {
      this.creatingWorkspace = false;
    }
  }

  dismissWorkspace(message: ChatMessage): void {
    message.applied = false;
    if (session.user && typeof message.id === 'number') {
      void api.put(`/api/ai/messages/${message.id}/applied`, { applied: false }).catch(() => {});
    } else if (!session.user && this.conversationId !== null) {
      const list = loadGuestGeneral().map((c) =>
        c.id === this.conversationId
          ? { ...c, messages: (c.messages ?? []).map((m) => (m.id === message.id ? { ...m, applied: false } : m)) }
          : c,
      );
      saveGuestGeneral(list);
    }
  }
}

export const generalChat = new GeneralChatStore();
