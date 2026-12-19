import { api } from '../api.ts';
import { session } from '../session.svelte.ts';
import { catalog, languageById } from './catalog.svelte.ts';
import { databases, toBase64 } from './databases.svelte.ts';
import type { EditorSelection } from './Editor.svelte';
import { fingerprint } from './fingerprint.ts';
import { askConfirm, notify, storage } from './ui.svelte.ts';
import { workspaces, type Workspace } from './workspaces.svelte.ts';

/**
 * AI Chat (terminalin yanındaki "AI Chat" sekmesi). Kullanıcı açık workspace hakkında yapay zekâyla yazışır; yapay
 * zekâ kodu açıklar, hata bulur, araç kullanarak dosya yazıp programı sandbox'ta çalıştırır (server: routes/ai.ts).
 *
 *   - Bağlam workspace'e özeldir: her workspace'in kendi sohbetleri vardır. "Yeni sohbet" bağlamı sıfırlar.
 *   - Cevap arka planda üretilir; bloklar (düşünce, cevap, araç adımları) SSE akışıyla canlı gelir.
 *   - Dosya değişiklikleri öneridir: fark olarak gösterilir; "Uygula" ile workspace'e yazılır, "Geri al" ile döner.
 *   - Giriş yapılmışsa sohbetler veritabanında saklanır; misafirin sohbetleri bu tarayıcıda (localStorage) durur ve
 *     geçmiş her mesajla sunucuya gönderilir.
 * Yapay zekânın yazdığı hiçbir metin HTML olarak yorumlanmaz (ChatPanel.svelte yalnızca metin çizer).
 */

export interface ChatBlock {
  type: 'thought' | 'text' | 'tool' | 'info' | 'error';
  text: string;
  detail?: string | null;
  status?: string | null;
}

export interface FileChange {
  name: string;
  content: string | null;
  status: 'added' | 'modified' | 'deleted';
  before?: string;
}

export interface ProposedWorkspace {
  name: string;
  languageId: number;
  languageName: string;
  mainFile: string;
  files: { name: string; content: string }[];
}

export interface ChatMessage {
  /** Giriş: sunucudaki kimlik; misafir: yerel kimlik ("m..."); kaydedilmemişse null. */
  id: number | string | null;
  role: 'user' | 'model';
  text: string;
  thought?: string | null;
  steps?: ChatBlock[] | null;
  changes?: FileChange[] | null;
  proposedWorkspace?: ProposedWorkspace | null;
  applied?: boolean | null;
  modelLabel?: string | null;
  tokens?: { input: number; output: number; thoughts: number; units: number } | null;
  date?: string | null;
  quota?: Quota;
}

export interface Conversation {
  id: number | string;
  title: string;
  updated: string;
  workspaceId?: number;
  workspaceKey?: string;
  workspaceName?: string;
  pinned?: boolean;
  /** Yalnızca misafirde: mesajlar da tarayıcıda durur. */
  messages?: ChatMessage[];
}

export interface Quota {
  loggedIn: boolean;
  budget: number;
  used: number;
  percentUsed: number;
  windowHours: number;
  resetSeconds?: number;
  resetText: string | null;
  guestBudget?: number;
  userBudget?: number;
  code?: string | null;
  message: string | null;
  /** provider: modelin geldiği servis (gemini/groq/cloudflare), owner: modeli geliştiren şirket (logo için) */
  models: { id: string; label: string; weight: number; provider: string; owner: string }[];
}

interface Snapshot {
  state: 'running' | 'done' | 'failed' | 'cancelled';
  offset: number;
  blocks: ChatBlock[];
  error?: string;
  result?: ChatMessage;
}

/** Süren bir cevap. */
interface Job {
  id: string | null;
  blocks: ChatBlock[];
  workspaceKey: string;
  storageKey: string;
  conversationId: number | string | null;
  stream: AbortController;
}

/** Workspace'in "Uygula"dan önceki hâli (Geri al için). */
type FilesSnapshot = { files: { name: string; content: string }[]; activeFile: string };

const MAX_GUEST_CONVERSATIONS = 10;
const RETRY_MS = 1500;

export const SUGGESTIONS = [
  'Bu kod ne yapıyor? Adım adım anlat.',
  'Kodda hata var mı? Bul ve düzelt.',
  'Programa kullanıcıdan girdi alan bir menü ekle ve dene.',
];

/** Not workspace'indeki öneriler (program çalıştırılmaz). */
export const NOTE_SUGGESTIONS = [
  'Bu notları kısaca özetle.',
  'Bu notlardan çalışma soruları hazırla.',
  'Notlarda eksik veya hatalı bir yer var mı?',
];

/** SQL çalışma ortamındaki öneriler (yapay zekâ sorguları veritabanının kopyasında dener). */
export const SQL_SUGGESTIONS = [
  'Veritabanımdaki tabloları ve ilişkilerini açıkla.',
  'Açık dosyadaki sorgularda hata var mı? Bul ve düzelt.',
  'Örnek verili küçük bir kütüphane veritabanı kur ve JOIN örnekleri yaz.',
];

export function titleFrom(text: string): string {
  const title = text.replace(/\s+/g, ' ').trim();
  return title.length <= 60 ? title : title.slice(0, 59) + '…';
}

export function formatTokens(n: number | undefined): string {
  if (!n) return '0';
  return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(n);
}

class ChatStore {
  quota = $state<Quota | null>(null);
  /** Bütçe alınamadıysa sebebi. */
  quotaError = $state('');
  model = $state(storage.get('oc-chat-model') ?? '');
  conversations = $state<Conversation[]>([]);
  conversationId = $state<number | string | null>(null);
  scope = $state<'workspace' | 'all'>('workspace');
  searchQuery = $state('');
  listLoading = $state(false);
  hasMore = $state(false);
  messages = $state<ChatMessage[]>([]);
  /** Sohbet yüklenirken/yüklenemediyse sohbet alanında gösterilen metin. */
  loadNotice = $state('');
  /** Gönderilemeyen mesajın sebebi (yazı kutusunun altında). */
  sendError = $state('');
  job = $state<Job | null>(null);
  /** Yazı kutusundaki metin (gönderilemezse geri konur). */
  draft = $state('');
  /** Bağlam çipleri: açık dosya ve editördeki seçili kod. */
  includeActiveFile = $state(true);
  includeSelection = $state(true);
  selection = $state<EditorSelection | null>(null);
  /** Kod bloğundaki "Editöre ekle" düğmesi için sayfa tarafından bağlanır. */
  onInsertCode: ((code: string) => void) | null = null;

  setSelection(sel: EditorSelection | null): void {
    this.selection = sel;
    if (sel) this.includeSelection = true;
  }
  /** "Geri al" için: mesaj kimliği → uygulamadan önceki workspace hâli (yalnızca bu sayfada). */
  private undo = $state<Record<string, FilesSnapshot>>({});
  private loadToken = 0;
  private listToken = 0;
  private pendingSelectId: number | string | null = null;
  /** Sohbetleri yüklenen workspace ve kullanıcı (değişince yeniden yüklenir). */
  private loadedFor = '';
  private loadedId: number | null = null;

  get activeConversation(): Conversation | null {
    return this.conversations.find((c) => c.id === this.conversationId) ?? null;
  }

  get enabled(): boolean {
    return catalog.limits.aiEnabled;
  }

  get busy(): boolean {
    return this.job !== null;
  }

  hasUndo(m: ChatMessage): boolean {
    return m.id !== null && !!this.undo[String(m.id)];
  }

  setModel(id: string): void {
    this.model = id;
    storage.set('oc-chat-model', id);
  }

  // ------------------------------------------------------------------
  // Bütçe
  // ------------------------------------------------------------------

  async loadQuota(): Promise<void> {
    try {
      this.showQuota(await api.post<Quota>('/api/ai/quota', { fingerprint: fingerprint() }));
      this.quotaError = '';
    } catch (error) {
      this.quotaError = (error as Error).message;
    }
  }

  private showQuota(quota: Quota): void {
    this.quota = quota;
    if (!quota.models.some((m) => m.id === this.model)) this.model = quota.models[0]?.id ?? '';
  }

  // ------------------------------------------------------------------
  // Sohbetler (workspace başına)
  // ------------------------------------------------------------------

  /** Misafirde sohbetlerin, girişte açık sohbetin hatırlandığı anahtar. Kaydedilmemiş bulut workspace'inde null. */
  private keyOf(ws: Workspace | null): string | null {
    return ws ? workspaces.storageKeyOf(ws) : null;
  }

  private guestLoad(storageKey: string): Conversation[] {
    try {
      const stored = JSON.parse(storage.get('oc-chat:' + storageKey) ?? 'null') as {
        conversations?: Conversation[];
      } | null;
      return Array.isArray(stored?.conversations) ? stored.conversations : [];
    } catch {
      return [];
    }
  }

  /** Misafirin sohbetlerini kaydeder; yer kalmadıysa en eski sohbetleri atarak tekrar dener. */
  private guestSave(storageKey: string, list: Conversation[]): void {
    list = list.slice(0, MAX_GUEST_CONVERSATIONS);
    while (!storage.set('oc-chat:' + storageKey, JSON.stringify({ conversations: list })) && list.length > 1)
      list.pop();
  }

  /** Misafir workspace'i silinince sohbetleri de silinir. */
  forgetWorkspace(storageKey: string | null): void {
    if (!storageKey) return;
    storage.remove('oc-chat:' + storageKey);
    storage.remove('oc-chat-active:' + storageKey);
  }

  /**
   * Misafir workspace'i girişte hesaba aktarıldığında, o workspace'e ait yerel AI sohbetlerini de sunucuya taşır.
   * Başarılı olunca yerel sohbet kaydı temizlenir; aktarılan sohbet sayısını döndürür.
   */
  async importGuestChats(guestUid: string, workspaceId: number): Promise<number> {
    if (!this.enabled) return 0;
    const storageKey = 'g-' + guestUid;
    const list = this.guestLoad(storageKey)
      .map((c) => ({
        title: c.title,
        updated: c.updated,
        messages: (c.messages ?? []).map((m) => ({
          role: m.role,
          text: m.text,
          thought: m.thought ?? null,
          applied: m.applied ?? null,
          date: m.date ?? null,
        })),
      }))
      .filter((c) => c.messages.length > 0);
    if (!list.length) {
      this.forgetWorkspace(storageKey);
      return 0;
    }
    try {
      const res = await api.post<{ imported: number }>(`/api/ai/workspaces/${workspaceId}/conversations/import`, {
        conversations: list,
      });
      this.forgetWorkspace(storageKey);
      // Aktif workspace bu ise sohbet listesi yeniden yüklensin
      if (workspaces.active?.id === workspaceId) {
        this.loadedFor = '';
        void this.sync(workspaces.active);
      }
      return res.imported;
    } catch {
      return 0;
    }
  }

  /** Açık workspace değişti (veya ilk kez kaydedildi): sohbet listesini ve son açık sohbeti yükle. */
  async sync(ws: Workspace | null): Promise<void> {
    const key = `${ws?.key ?? ''}:${session.user?.id ?? ''}`;
    const id = ws?.id ?? null;
    if (key === this.loadedFor && id === this.loadedId) return;
    // Aynı workspace yalnızca ilk kez kaydedildiyse (kimliği yeni geldi) henüz sohbeti yoktur: ekrandakini koru
    // (ilk mesaj gönderilirken kaydedilir; sohbet listesi sıfırlanmasın)
    const firstSave = key === this.loadedFor && this.loadedId === null;
    this.loadedFor = key;
    this.loadedId = id;
    if (firstSave) return;
    const token = ++this.loadToken;
    const pending = this.pendingSelectId;
    this.pendingSelectId = null;
    this.conversationId = null;
    this.messages = [];
    this.loadNotice = '';
    const storageKey = this.keyOf(ws);
    if (!ws || !storageKey) {
      this.conversations = [];
      this.hasMore = false;
      return;
    }
    await this.refreshList();
    if (token !== this.loadToken) return;
    const targetId =
      pending !== null && this.conversations.some((c) => c.id === pending) ? pending : this.remembered(storageKey, ws);
    await this.select(targetId);
  }

  private sortConversations(list: Conversation[]): Conversation[] {
    return list.slice().sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (b.updated || '').localeCompare(a.updated || '');
    });
  }

  private guestListFor(scope: 'workspace' | 'all', q: string): Conversation[] {
    const targets = scope === 'all' ? workspaces.list : workspaces.active ? [workspaces.active] : [];
    const needle = q.trim().toLocaleLowerCase('tr');
    const all: Conversation[] = [];
    for (const ws of targets) {
      const storageKey = this.keyOf(ws);
      if (!storageKey) continue;
      for (const c of this.guestLoad(storageKey)) {
        if (needle) {
          const inTitle = c.title.toLocaleLowerCase('tr').includes(needle);
          const inMsg = (c.messages ?? []).some((m) => m.text.toLocaleLowerCase('tr').includes(needle));
          if (!inTitle && !inMsg) continue;
        }
        all.push({ ...c, workspaceKey: ws.key, workspaceName: ws.name });
      }
    }
    return this.sortConversations(all);
  }

  setScope(scope: 'workspace' | 'all'): void {
    if (this.scope === scope) return;
    this.scope = scope;
    void this.refreshList();
  }

  setSearch(query: string): void {
    this.searchQuery = query;
    void this.refreshList();
  }

  /** Mevcut kapsam ve arama metnine göre sohbet listesini yeniler (veya sayfa ekler). */
  async refreshList(append = false): Promise<void> {
    const ws = workspaces.active;
    const token = ++this.listToken;
    if (!session.user) {
      this.conversations = this.guestListFor(this.scope, this.searchQuery);
      this.hasMore = false;
      this.listLoading = false;
      return;
    }
    if (this.scope === 'workspace' && !ws?.id) {
      this.conversations = [];
      this.hasMore = false;
      this.listLoading = false;
      return;
    }
    this.listLoading = true;
    try {
      const params = new URLSearchParams({ scope: this.scope });
      if (this.scope === 'workspace' && ws?.id) params.set('workspaceId', String(ws.id));
      if (this.searchQuery.trim()) params.set('q', this.searchQuery.trim());
      if (append) {
        const last = [...this.conversations].reverse().find((c) => !c.pinned) ?? this.conversations.at(-1);
        if (last?.updated) params.set('before', last.updated);
      }
      const result = await api.get<{ conversations: Conversation[]; hasMore: boolean }>(
        `/api/ai/conversations?${params}`,
      );
      if (token !== this.listToken) return;
      if (append) {
        const existing = new Set(this.conversations.map((c) => c.id));
        this.conversations = [...this.conversations, ...result.conversations.filter((c) => !existing.has(c.id))];
      } else {
        this.conversations = result.conversations;
      }
      this.hasMore = result.hasMore;
    } catch (error) {
      if (token === this.listToken && !append) this.loadNotice = (error as Error).message;
    } finally {
      if (token === this.listToken) this.listLoading = false;
    }
  }

  private remembered(storageKey: string, ws: Workspace): number | string | null {
    const value = storage.get('oc-chat-active:' + storageKey);
    const inThisWs = this.conversations.filter((c) =>
      session.user
        ? c.workspaceId === undefined || c.workspaceId === ws.id
        : c.workspaceKey === undefined || c.workspaceKey === ws.key,
    );
    return inThisWs.find((c) => String(c.id) === value)?.id ?? inThisWs[0]?.id ?? null;
  }

  /** Genel sohbet bir workspace'e bağlandığında (AI workspace kartı), o workspace'te aynı sohbeti açar. */
  openAfterAttach(ws: Workspace, conversationId: number | string | null): void {
    this.pendingSelectId = conversationId;
    this.loadedFor = '';
    this.loadedId = null;
    void this.sync(ws);
  }

  /** Listeden bir sohbet açar; başka workspace'teyse önce o workspace'e geçer. */
  openConversation(conv: Conversation): void {
    const active = workspaces.active;
    if (session.user && conv.workspaceId !== undefined && conv.workspaceId !== active?.id) {
      const target = workspaces.list.find((w) => w.id === conv.workspaceId);
      if (target) {
        this.pendingSelectId = conv.id;
        workspaces.select(target);
        return;
      }
    } else if (!session.user && conv.workspaceKey && conv.workspaceKey !== active?.key) {
      const target = workspaces.byKey(conv.workspaceKey);
      if (target) {
        this.pendingSelectId = conv.id;
        workspaces.select(target);
        return;
      }
    }
    void this.select(conv.id);
  }

  private guestStorageKeyOf(conv: Conversation): string | null {
    const ws = conv.workspaceKey ? workspaces.byKey(conv.workspaceKey) : workspaces.active;
    return this.keyOf(ws);
  }

  async renameConversation(conv: Conversation, rawTitle: string): Promise<boolean> {
    const title = rawTitle.trim().slice(0, 120);
    if (!title || title === conv.title) return false;
    if (session.user) {
      try {
        await api.put(`/api/ai/conversations/${conv.id}`, { title });
      } catch (error) {
        notify('Sohbet adı değiştirilemedi: ' + (error as Error).message, 'error');
        return false;
      }
    } else {
      const sk = this.guestStorageKeyOf(conv);
      if (!sk) return false;
      const list = this.guestLoad(sk).map((c) => (c.id === conv.id ? { ...c, title } : c));
      this.guestSave(sk, list);
    }
    this.conversations = this.conversations.map((c) => (c.id === conv.id ? { ...c, title } : c));
    return true;
  }

  async togglePin(conv: Conversation): Promise<void> {
    const pinned = !conv.pinned;
    if (session.user) {
      try {
        await api.put(`/api/ai/conversations/${conv.id}`, { pinned });
      } catch (error) {
        notify('Sabitleme değiştirilemedi: ' + (error as Error).message, 'error');
        return;
      }
    } else {
      const sk = this.guestStorageKeyOf(conv);
      if (!sk) return;
      const list = this.guestLoad(sk).map((c) => (c.id === conv.id ? { ...c, pinned } : c));
      this.guestSave(sk, list);
    }
    this.conversations = this.sortConversations(
      this.conversations.map((c) => (c.id === conv.id ? { ...c, pinned } : c)),
    );
  }

  async deleteConversationById(conv: Conversation): Promise<void> {
    const ok = await askConfirm({
      title: 'Sohbet silinsin mi?',
      message: `"${conv.title}" sohbeti silinecek. Bu işlem geri alınamaz.`,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok) return;
    if (session.user) {
      try {
        await api.delete(`/api/ai/conversations/${conv.id}`);
      } catch (error) {
        notify('Sohbet silinemedi: ' + (error as Error).message, 'error');
        return;
      }
    } else {
      const sk = this.guestStorageKeyOf(conv);
      if (!sk) return;
      this.guestSave(
        sk,
        this.guestLoad(sk).filter((c) => c.id !== conv.id),
      );
    }
    const wasActive = this.conversationId === conv.id;
    this.conversations = this.conversations.filter((c) => c.id !== conv.id);
    if (wasActive) {
      const active = workspaces.active;
      const next = this.conversations.find((c) =>
        session.user ? c.workspaceId === active?.id : c.workspaceKey === active?.key,
      );
      await this.select(next?.id ?? null);
    }
  }

  async select(id: number | string | null): Promise<void> {
    const token = ++this.loadToken;
    const ws = workspaces.active;
    const storageKey = this.keyOf(ws);
    this.conversationId = id;
    this.messages = [];
    this.loadNotice = '';
    if (storageKey) {
      if (id === null) storage.remove('oc-chat-active:' + storageKey);
      else storage.set('oc-chat-active:' + storageKey, String(id));
    }
    if (id === null) return;
    if (!session.user) {
      this.messages = this.conversations.find((c) => c.id === id)?.messages ?? [];
      return;
    }
    this.loadNotice = 'Sohbet yükleniyor…';
    try {
      const result = await api.get<{ messages: ChatMessage[] }>(`/api/ai/conversations/${id}/messages`);
      if (token !== this.loadToken) return;
      this.messages = result.messages;
      this.loadNotice = '';
    } catch (error) {
      if (token === this.loadToken) this.loadNotice = (error as Error).message;
    }
  }

  async deleteConversation(): Promise<void> {
    const conv = this.activeConversation;
    if (conv) await this.deleteConversationById(conv);
  }

  // ------------------------------------------------------------------
  // Mesaj gönderme ve canlı cevap
  // ------------------------------------------------------------------

  async send(overrideText?: string): Promise<void> {
    const raw = (overrideText ?? this.draft).trim();
    const ws = workspaces.active;
    // Bulut workspace'i henüz kaydedilmediyse anahtarı yoktur; kaydedilince (ensureSaved) aşağıda yeniden alınır
    const storageKey = this.keyOf(ws) ?? (ws && session.user ? 'kaydedilmedi' : null);
    if (!raw || this.job || !ws || !storageKey || this.quota?.message) return;

    // Seçili kod çipi açıksa mesaja bağlam olarak ekle (yeniden üret / düzenle sırasında eklenmez)
    let text = raw;
    if (overrideText === undefined && this.includeSelection && this.selection?.text.trim()) {
      const sel = this.selection;
      const range = sel.startLine === sel.endLine ? `satır ${sel.startLine}` : `satır ${sel.startLine}–${sel.endLine}`;
      const prefix = `Seçili kod (${sel.file}, ${range}):\n\`\`\`\n${sel.text}\n\`\`\`\n\n`;
      if (prefix.length + raw.length <= catalog.limits.aiMaxMessage) {
        text = prefix + raw;
      }
    }

    const userMessage: ChatMessage = { id: null, role: 'user', text, date: new Date().toISOString() };
    const history = this.messages.slice();
    if (overrideText === undefined) this.draft = '';
    this.sendError = '';
    this.messages.push(userMessage);
    this.job = {
      id: null,
      blocks: [],
      workspaceKey: ws.key,
      storageKey,
      conversationId: this.conversationId,
      stream: new AbortController(),
    };
    // $state vekili (proxy) üzerinden değiştirilsin ki arayüz güncellensin
    const job = this.job;

    try {
      // Giriş yapılmışsa workspace önce kaydedilir (sohbet sunucuda workspace'e bağlanır)
      const workspaceId = session.user ? await workspaces.ensureSaved(ws.key) : null;
      const started = await api.post<{ jobId: string; conversationId: number | null }>('/api/ai/send', {
        workspaceId,
        conversationId: session.user ? this.conversationId : null,
        history: session.user ? undefined : history.map(guestHistoryItem),
        languageId: ws.languageId,
        activeFile: this.includeActiveFile ? ws.activeFile : null,
        files: ws.files.map((f) => ({ name: f.name, content: f.content })),
        // Misafirin SQL veritabanı yalnızca tarayıcıda durur: yapay zekâ sorguları onun kopyasında dener
        ...(!session.user && languageById(ws.languageId)?.kind === 'sql'
          ? { database: await databases.load(ws).then((d) => (d ? toBase64(d) : null)) }
          : {}),
        message: text,
        model: this.model || null,
        fingerprint: fingerprint(),
      });
      job.id = started.jobId;
      if (session.user) {
        if (job.conversationId === null && started.conversationId) {
          job.conversationId = started.conversationId;
          job.storageKey = this.keyOf(workspaces.byKey(ws.key)) ?? job.storageKey;
          if (workspaces.activeKey === ws.key && this.conversationId === null) {
            this.conversationId = started.conversationId;
            this.conversations = this.sortConversations([
              {
                id: started.conversationId,
                title: titleFrom(text),
                updated: new Date().toISOString(),
                workspaceId: workspaceId ?? undefined,
                workspaceName: ws.name,
                pinned: false,
              },
              ...this.conversations,
            ]);
            storage.set('oc-chat-active:' + job.storageKey, String(started.conversationId));
          }
        }
      } else {
        this.saveGuestMessage(job, userMessage, text);
      }
      void this.follow(job);
    } catch (error) {
      // Gönderilemeyen mesaj geri kutuya
      const last = this.messages.at(-1);
      if (last?.role === 'user' && last.text === text) this.messages.pop();
      if (overrideText === undefined) this.draft = raw;
      this.job = null;
      this.sendError = (error as Error).message;
      void this.loadQuota();
    }
  }

  /** Son turu silip (sunucuda veya yerelde) verilen kullanıcı metniyle yeniden gönderir. */
  async editAndResend(userIndex: number, newText: string): Promise<void> {
    const trimmed = newText.trim();
    if (!trimmed || this.job || this.quota?.message) return;
    const target = this.messages[userIndex];
    if (!target || target.role !== 'user') return;

    if (session.user && typeof this.conversationId === 'number') {
      // Sunucudaki mesaj kimliği yoksa (henüz yenilenmediyse) önce mesajları çekip kimliği bul
      let fromId = typeof target.id === 'number' ? target.id : null;
      if (fromId === null) {
        try {
          const fresh = await api.get<{ messages: ChatMessage[] }>(
            `/api/ai/conversations/${this.conversationId}/messages`,
          );
          const matched = fresh.messages[userIndex];
          if (matched && typeof matched.id === 'number') fromId = matched.id;
        } catch {
          /* yok say */
        }
      }
      if (fromId !== null) {
        try {
          await api.post(`/api/ai/conversations/${this.conversationId}/truncate`, { fromMessageId: fromId });
        } catch (error) {
          notify('Mesaj güncellenemedi: ' + (error as Error).message, 'error');
          return;
        }
      }
    } else if (!session.user) {
      const sk = this.keyOf(workspaces.active);
      if (sk && this.conversationId !== null) {
        const list = this.guestLoad(sk).map((c) =>
          c.id === this.conversationId ? { ...c, messages: (c.messages ?? []).slice(0, userIndex) } : c,
        );
        this.guestSave(sk, list);
      }
    }

    this.messages = this.messages.slice(0, userIndex);
    await this.send(trimmed);
  }

  /** Son cevabı yeniden üretir (son kullanıcı mesajından itibaren kesip yeniden gönderir). */
  async regenerate(): Promise<void> {
    if (this.job || this.quota?.message) return;
    let lastUserIndex = -1;
    for (let i = this.messages.length - 1; i >= 0; i--) {
      if (this.messages[i]?.role === 'user') {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex < 0) return;
    await this.editAndResend(lastUserIndex, this.messages[lastUserIndex]!.text);
  }

  /** Misafir: mesajı ait olduğu workspace'in yerel sohbetine yazar (gerekirse sohbet açar). */
  private saveGuestMessage(owner: Job, message: ChatMessage, firstText?: string): void {
    const list = this.guestLoad(owner.storageKey);
    let conversation = list.find((c) => c.id === owner.conversationId);
    if (!conversation) {
      conversation = {
        id: 'l' + Date.now().toString(36),
        title: titleFrom(firstText ?? message.text),
        updated: '',
        messages: [],
      };
      list.unshift(conversation);
      owner.conversationId = conversation.id;
    }
    (conversation.messages ??= []).push(message);
    conversation.updated = new Date().toISOString();
    list.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
    this.guestSave(owner.storageKey, list);
    // Şu an bu workspace açıksa listeyi tazele
    const active = workspaces.active;
    if (active && this.keyOf(active) === owner.storageKey) {
      this.conversations = this.guestListFor(this.scope, this.searchQuery);
      if (this.conversationId === null || this.conversationId === owner.conversationId) {
        this.conversationId = owner.conversationId;
        storage.set('oc-chat-active:' + owner.storageKey, String(owner.conversationId));
      }
    }
  }

  /**
   * Turun bloklarını SSE akışından okur. Bağlantı koparsa kaldığı yerden (since = elimizdeki blok sayısı) yeniden
   * bağlanır; art arda 5 başarısızlıktan sonra cevap hatalı biter.
   */
  private async follow(job: Job): Promise<void> {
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
            if (!data) continue; // ": ping"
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

  private complete(job: Job, result: ChatMessage): void {
    result.role = 'model';
    if (!session.user) {
      result.id = 'm' + Date.now().toString(36);
      const stored = { ...result };
      delete stored.quota; // tarayıcıda saklanan mesajda bütçe bilgisi gerekmez
      this.saveGuestMessage(job, stored);
    }
    // Bu cevabın sohbeti açıksa listeye ekle
    const visible = workspaces.activeKey === job.workspaceKey && this.conversationId === job.conversationId;
    this.job = null;
    if (visible) this.messages.push(result);
    if (result.quota) this.showQuota(result.quota);
    else void this.loadQuota();
    if (!visible && result.changes?.length) {
      notify("AI Chat cevabı hazır (başka bir çalışma ortamında). O çalışma ortamına dönünce görebilirsin.", 'info');
    }
  }

  async stop(): Promise<void> {
    const job = this.job;
    if (!job?.id) return;
    try {
      await api.post(`/api/ai/jobs/${job.id}/cancel`);
    } catch {
      // tur zaten bitmiş olabilir
    }
  }

  /** Sayfadan çıkarken akış kapatılır (tur sunucuda biter ve kaydedilir). */
  dispose(): void {
    this.job?.stream.abort();
  }

  // ------------------------------------------------------------------
  // Önerilen değişiklikler: Uygula / Reddet / Geri al
  // ------------------------------------------------------------------

  async apply(m: ChatMessage): Promise<void> {
    const ws = workspaces.active;
    if (!ws || !m.changes) return;
    // Yapay zekâ çalışırken (veya sonra) aynı dosyalar değiştirildiyse üzerine yazmadan önce sor
    const current = new Map(ws.files.map((f) => [f.name, f.content]));
    const edited = m.changes
      .filter((c) => c.status !== 'added' && current.has(c.name) && current.get(c.name) !== (c.before ?? ''))
      .map((c) => c.name);
    if (
      edited.length &&
      !(await askConfirm({
        title: 'Dosyalar değiştirilmiş',
        message: `${edited.join(', ')} bu öneriden sonra değiştirilmiş. Uygularsan o değişikliklerin üzerine yazılır.`,
        confirmText: 'Yine de uygula',
      }))
    ) {
      return;
    }
    if (workspaces.active !== ws) return;
    const snapshot = workspaces.applyChanges(
      ws.key,
      m.changes.map((c) => ({ name: c.name, content: c.content ?? '', status: c.status })),
    );
    if (!snapshot) return;
    if (m.id !== null) this.undo[String(m.id)] = snapshot;
    this.setApplied(m, true);
    notify(`${m.changes.length} dosya AI Chat önerisiyle güncellendi.`, 'success', {
      label: 'Geri al',
      onClick: () => this.revert(m),
    });
  }

  revert(m: ChatMessage): void {
    const ws = workspaces.active;
    const snapshot = m.id !== null ? this.undo[String(m.id)] : undefined;
    if (!ws || !snapshot) return;
    if (workspaces.restoreFiles(ws.key, snapshot)) {
      delete this.undo[String(m.id)];
      this.setApplied(m, false);
      notify('Çalışma ortamı AI Chat önerisinden önceki haline döndürüldü.', 'info');
    }
  }

  /** Uygulandı bilgisi kaydedilir: yapay zekâ sonraki mesajlarda önerisinin uygulanıp uygulanmadığını bilir. */
  setApplied(m: ChatMessage, applied: boolean): void {
    m.applied = applied;
    if (session.user) {
      if (typeof m.id === 'number') api.put(`/api/ai/messages/${m.id}/applied`, { applied }).catch(() => {});
      return;
    }
    const storageKey = this.keyOf(workspaces.active);
    if (!storageKey) return;
    const list = this.guestLoad(storageKey);
    for (const conversation of list) {
      for (const message of conversation.messages ?? []) if (message.id === m.id) message.applied = applied;
    }
    this.guestSave(storageKey, list);
  }
}

function guestHistoryItem(m: ChatMessage) {
  return {
    role: m.role,
    text: m.text,
    applied: m.applied === true,
    changes: (m.changes ?? []).map((c) => ({ name: c.name, status: c.status })),
  };
}

function errorResult(message: string, blocks: ChatBlock[]): ChatMessage {
  return { id: null, role: 'model', text: '⚠ ' + message, steps: [...blocks, { type: 'error', text: message }] };
}

export const chat = new ChatStore();
