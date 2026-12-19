// Etkileşimli terminal.
//
// "Çalıştır"a basılınca /ws/terminal'e WebSocket ile bağlanılır ve açık workspace'in tüm dosyaları gönderilir.
// Programın çıktısı geldikçe terminale yazılır; program girdi beklerken kullanıcının yazdığı her satır (Enter)
// anında programın stdin'ine gider. Mesaj biçimi: apps/server/src/routes/terminal.ts
//
// Her workspace'in kendi terminal oturumu vardır (çıktı, rozetler, grafikler, bağlantı):
//   - Başka bir workspace'e geçince çalışan program arka planda sürer; geri dönünce çıktı kaldığı yerden görünür.
//   - Çıktı bu tarayıcıda (localStorage) workspace'e göre saklanır; sayfa yenilense de son çıktı görünür.
//   - Sunucu aynı anda yalnızca bir program çalıştırmaya izin verir; başka workspace'te program çalışırken
//     "Çalıştır"a basılırsa onu durdurmak için onay sorulur.
//
// Güvenlik: çıktı ve kullanıcı metinleri her zaman textContent ile eklenir (HTML olarak yorumlanmaz).
import { errorText } from '../api.ts';
import { fromBase64, toBase64 } from './databases.svelte.ts';
import { askConfirm, storage } from './ui.svelte.ts';

export type SegmentClass = 'term-out' | 'term-err' | 'term-warn' | 'term-system' | 'term-error' | 'term-input';
type Segment = [string, SegmentClass];
export type Badge = [string, string] | null;

const STORE_PREFIX = 'oc-terminal:';
const MAX_KEPT_CHARS = 200_000; // bellekte workspace başına en fazla bu kadar çıktı tutulur (eskisi silinir)
const MAX_STORED_CHARS = 50_000; // tarayıcıya kaydedilen kısım (localStorage alanı sınırlı)
const FLUSH_DELAY_MS = 25;
export const WELCOME =
  "Çalıştır'a basın. Program çıktısı burada anlık görünür; program girdi beklerken aşağıya yazıp Enter'a basın.";
const CLASSES = new Set<string>(['term-out', 'term-err', 'term-warn', 'term-system', 'term-error', 'term-input']);
const BADGE_CLASSES = /^[a-z0-9 -]*$/;

export interface RunPayload {
  key: string;
  name: string;
  languageId: number;
  files: { name: string; content: string }[];
  /** SQL çalışma ortamı: çalıştırılacak .sql dosyası, veritabanını okuma ve değişen veritabanını saklama. */
  sql?: {
    entry: string;
    load: () => Promise<Uint8Array | null>;
    save: (data: Uint8Array) => void;
  };
}

/** Programın workspace klasörüne yazdığı bir dosya (sunucu workspace kurallarından geçirmiştir). */
export interface WrittenFile {
  name: string;
  status: 'added' | 'modified' | 'deleted';
  content: string;
  before: string | null;
}

const WRITTEN_STATUSES = new Set(['added', 'modified', 'deleted']);

function parseWrittenFiles(value: unknown): WrittenFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (f): f is WrittenFile =>
      !!f &&
      typeof f.name === 'string' &&
      WRITTEN_STATUSES.has(f.status) &&
      typeof f.content === 'string' &&
      (f.before === null || typeof f.before === 'string'),
  );
}

interface ResultMessage {
  status: string;
  exitCode: number | null;
  durationMs: number;
  compileDurationMs: number;
  compileFailed: boolean;
  warnings?: string[];
}

export class TerminalSession {
  segments: Segment[] = [];
  length = 0;
  badges = $state<Record<'status' | 'exit' | 'duration' | 'compile', Badge>>({
    status: ['Hazır', 'bg-secondary'],
    exit: null,
    duration: null,
    compile: null,
  });
  figures = $state.raw<string[]>([]); // bu çalıştırmada üretilen PNG'ler (base64)
  figureIndex = $state(0);
  figuresOpen = $state(false);
  /** Programın oluşturduğu/değiştirdiği dosyalar ve kullanıcının kararı (Uygula / Yok say). */
  written = $state.raw<WrittenFile[]>([]);
  writtenState = $state<'pending' | 'applied' | 'ignored'>('pending');
  /** Uygulamadan önceki workspace (Geri al için). */
  writtenUndo: { files: { name: string; content: string }[]; activeFile: string } | null = null;
  socket = $state.raw<WebSocket | null>(null);
  eofSent = $state(false);
  finished = false; // sunucu son mesajı (result/error) gönderdi mi?
  history: string[] = []; // gönderilen girdi satırları (↑ / ↓; yalnızca bellekte)
  historyIndex = 0;
  afterClose: (() => void) | null = null; // bağlantı kapanınca çalışacak iş (başka workspace'i başlatmak)

  constructor(
    readonly key: string | null,
    /** Çıktının tarayıcıda saklandığı anahtar (workspace kaydedilmemişse null). Her seferinde yeniden sorulur. */
    readonly storeKey: () => string | null,
  ) {}
}

class TerminalManager {
  private sessions = new Map<string, TerminalSession>();
  current = $state.raw<TerminalSession>(new TerminalSession(null, () => null));
  private output: HTMLElement | null = null;
  private pending: Segment[] = [];
  private flushScheduled = false;
  /** Çıktı ekrana yazıldıktan sonra (arama açıksa yeniden aramak için). */
  onRedraw: (() => void) | null = null;
  /** Program "Çalışıyor" durumuna geçince (girdi kutusuna odaklanmak için). */
  onRunning: (() => void) | null = null;
  /** Workspace adı ve saklama anahtarı (workspaces.svelte.ts verir). */
  info: (key: string) => { name: string; storeKey: string | null } | null = () => null;

  /** Terminal çıktısının çizildiği <pre>. */
  attach(element: HTMLElement | null): void {
    this.output = element;
    if (element) this.redraw();
  }

  sessionFor(key: string): TerminalSession {
    let session = this.sessions.get(key);
    if (!session) {
      session = new TerminalSession(key, () => this.info(key)?.storeKey ?? null);
      this.sessions.set(key, session);
      this.restore(session);
    }
    return session;
  }

  runningSession(): TerminalSession | null {
    for (const session of this.sessions.values()) if (session.socket) return session;
    return null;
  }

  // ------------------------------------------------------------------
  // Tarayıcıda saklama
  // ------------------------------------------------------------------

  save(session: TerminalSession): void {
    const key = session.storeKey();
    if (!key) return;
    if (!session.segments.length) {
      storage.remove(STORE_PREFIX + key);
      return;
    }
    // Son MAX_STORED_CHARS karakter saklanır
    const kept: Segment[] = [];
    let total = 0;
    for (let i = session.segments.length - 1; i >= 0 && total < MAX_STORED_CHARS; i--) {
      const [segmentText, cls] = session.segments[i]!;
      let text = segmentText;
      if (total + text.length > MAX_STORED_CHARS) text = text.slice(text.length - (MAX_STORED_CHARS - total));
      kept.unshift([text, cls]);
      total += text.length;
    }
    storage.set(
      STORE_PREFIX + key,
      JSON.stringify({
        version: 1,
        segments: kept,
        badges: session.badges,
        running: !!session.socket, // sayfa kapanırken program çalışıyordu
        savedAt: new Date().toISOString(),
      }),
    );
  }

  private restore(session: TerminalSession): void {
    const key = session.storeKey();
    if (!key) return;
    let stored: { segments?: unknown; badges?: Record<string, unknown>; running?: boolean } | null = null;
    try {
      stored = JSON.parse(storage.get(STORE_PREFIX + key) ?? 'null');
    } catch {
      /* bozuk kayıt */
    }
    if (!stored || !Array.isArray(stored.segments)) return;
    for (const s of stored.segments as unknown[]) {
      if (Array.isArray(s) && typeof s[0] === 'string' && CLASSES.has(s[1])) this.append(session, s[0], s[1] as SegmentClass);
    }
    if (stored.badges) {
      for (const name of Object.keys(session.badges) as (keyof TerminalSession['badges'])[]) {
        const b = stored.badges[name];
        if (Array.isArray(b) && typeof b[0] === 'string' && typeof b[1] === 'string' && BADGE_CLASSES.test(b[1]))
          session.badges[name] = [b[0], b[1]];
      }
    }
    if (stored.running) {
      this.append(session, '\n[Sayfa kapatıldığı için program durduruldu.]\n', 'term-system');
      session.badges.status = ['Durduruldu', 'bg-secondary'];
    }
  }

  forget(storeKey: string | null): void {
    if (storeKey) storage.remove(STORE_PREFIX + storeKey);
  }

  // ------------------------------------------------------------------
  // Ekrana yazma
  // ------------------------------------------------------------------
  // Çıktı ekrana hemen değil, kısa aralıklarla (saniyede en fazla ~40 kez) toplu yazılır. Aksi hâlde
  // "while True: print(...)" gibi bir program tarayıcıyı dondurur ve "Durdur" düğmesine basılamaz.

  write(session: TerminalSession, text: string, cls: SegmentClass): void {
    if (!text) return;
    this.append(session, text, cls);
    if (session !== this.current) return;
    this.pending.push([text, cls]);
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      // requestAnimationFrame yerine setTimeout: sekme arka plandayken rAF hiç çalışmaz
      setTimeout(() => this.flush(), FLUSH_DELAY_MS);
    }
  }

  /** Oturumun bellekteki çıktısına ekler (aynı sınıftaki ardışık parçalar birleşir). */
  private append(session: TerminalSession, text: string, cls: SegmentClass): void {
    const last = session.segments[session.segments.length - 1];
    if (last && last[1] === cls) last[0] += text;
    else session.segments.push([text, cls]);
    session.length += text.length;
    // Çok uzayan çıktının başı atılır
    while (session.length > MAX_KEPT_CHARS && session.segments.length > 1) {
      session.length -= session.segments.shift()![0].length;
    }
  }

  flush(): void {
    this.flushScheduled = false;
    if (!this.pending.length || !this.output) {
      this.pending = [];
      return;
    }
    this.output.appendChild(fragmentOf(this.pending));
    this.pending = [];
    this.output.scrollTop = this.output.scrollHeight; // tek seferde en alta kaydır
  }

  /** Ekranı oturumun tüm çıktısıyla yeniden çizer (workspace değişince). */
  redraw(): void {
    this.pending = [];
    const output = this.output;
    if (!output) return;
    output.textContent = '';
    const segments = this.current.segments;
    output.appendChild(segments.length ? fragmentOf(segments) : makeSpan(WELCOME, 'term-system'));
    output.scrollTop = output.scrollHeight;
    this.onRedraw?.();
  }

  plainText(): string {
    this.flush();
    return this.current.segments.map((s) => s[0]).join('');
  }

  private newLineIfNeeded(session: TerminalSession): void {
    const last = session.segments[session.segments.length - 1];
    if (last && !last[0].endsWith('\n')) this.write(session, '\n', 'term-system');
  }

  private reset(session: TerminalSession): void {
    session.segments = [];
    session.length = 0;
    session.figures = [];
    session.figureIndex = 0;
    session.figuresOpen = false;
    session.written = [];
    session.writtenState = 'pending';
    session.writtenUndo = null;
    session.badges.exit = null;
    session.badges.duration = null;
    session.badges.compile = null;
    if (session === this.current && this.output) {
      // Hoş geldin metni de silinir: yeni çıktı boş ekrana yazılır
      this.pending = [];
      this.output.textContent = '';
      this.onRedraw?.();
    }
  }

  /** "Temizle". */
  clear(): void {
    const session = this.current;
    if (session.socket) return;
    this.reset(session);
    session.badges.status = ['Hazır', 'bg-secondary'];
    this.redraw();
    this.save(session);
  }

  // ------------------------------------------------------------------
  // Workspace değişimi
  // ------------------------------------------------------------------

  show(key: string | null): void {
    if (this.current.key === key) return;
    this.flush();
    if (this.current.key) this.save(this.current);
    this.current = key ? this.sessionFor(key) : new TerminalSession(null, () => null);
    this.redraw();
  }

  /** Workspace silindi: bağlantı kapanır (sunucu programı durdurur), saklanan çıktı silinir. */
  remove(key: string, storeKey: string | null): void {
    const session = this.sessions.get(key);
    if (session) {
      session.afterClose = null;
      session.socket?.close();
      this.sessions.delete(key);
    }
    this.forget(storeKey);
  }

  /** Sayfa kapanırken: her oturumun çıktısı saklansın. */
  saveAll(): void {
    this.flush();
    for (const session of this.sessions.values()) this.save(session);
  }

  // ------------------------------------------------------------------
  // Çalıştırma
  // ------------------------------------------------------------------

  async run(payload: RunPayload | null): Promise<void> {
    if (!payload) {
      this.reset(this.current);
      this.write(this.current, '[Önce soldan bir çalışma ortamı seçin veya oluşturun.]\n', 'term-error');
      return;
    }
    const session = this.sessionFor(payload.key);
    if (session.socket) return;
    if (!payload.files.some((f) => f.content.trim().length > 0)) {
      this.reset(session);
      this.write(session, payload.sql ? '[Çalıştırılacak SQL yok.]\n' : '[Çalıştırılacak kod yok.]\n', 'term-error');
      return;
    }
    // Aynı anda tek program: başka workspace'te çalışan varsa onay alıp onu durdur, kapanınca başla
    const other = this.runningSession();
    if (other) {
      const otherName = (other.key && this.info(other.key)?.name) || 'Başka bir';
      const ok = await askConfirm({
        title: 'Başka bir program çalışıyor',
        message:
          `"${otherName}" çalışma ortamında bir program hâlâ çalışıyor. Aynı anda yalnızca bir program çalıştırılabilir. ` +
          'O program durdurulup bu çalışma ortamı çalıştırılsın mı?',
        confirmText: 'Durdur ve çalıştır',
      });
      if (!ok || session.socket) return;
      if (!other.socket) {
        // Pencere açıkken öteki program kendiliğinden bitti
        this.start(session, payload);
        return;
      }
      session.badges.status = ['Önceki program durduruluyor…', 'bg-secondary'];
      other.afterClose = () => this.start(session, payload);
      this.stop(other);
      return;
    }
    this.start(session, payload);
  }

  private start(session: TerminalSession, payload: RunPayload): void {
    this.reset(session);
    session.finished = false;
    session.eofSent = false;
    session.badges.status = ['Bağlanıyor…', 'bg-info text-dark'];
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/terminal';
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      session.badges.status = ['Bağlanılamadı', 'bg-danger'];
      return;
    }
    session.socket = socket;
    // SQL: veritabanı bağlantı açılırken okunur (üyede sunucudan, misafirde IndexedDB'den)
    const database = payload.sql ? payload.sql.load() : Promise.resolve(null);
    socket.onopen = async () => {
      let data: Uint8Array | null;
      try {
        data = await database;
      } catch (error) {
        this.write(session, `[Veritabanı okunamadı: ${errorText(error)}]\n`, 'term-error');
        socket.close();
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(
        JSON.stringify({
          type: 'start',
          languageId: payload.languageId,
          files: payload.files,
          ...(payload.sql ? { entry: payload.sql.entry, ...(data ? { database: toBase64(data) } : {}) } : {}),
        }),
      );
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (message.type === 'database' && payload.sql && typeof message.data === 'string') {
          payload.sql.save(fromBase64(message.data));
          return;
        }
        this.handleMessage(session, message);
      } catch {
        /* bozuk mesaj */
      }
    };
    socket.onclose = () => {
      if (!session.finished) {
        session.badges.status = ['Bağlantı kesildi', 'bg-danger'];
        this.write(session, '\n[Sunucuyla bağlantı kesildi.]\n', 'term-error');
      }
      session.socket = null;
      this.save(session);
      const next = session.afterClose;
      session.afterClose = null;
      next?.();
    };
  }

  private handleMessage(session: TerminalSession, msg: Record<string, unknown>): void {
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    switch (msg.type) {
      case 'status':
        session.badges.status = [text(msg.text), 'bg-info text-dark'];
        if (msg.text === 'Çalışıyor' && session === this.current) this.onRunning?.();
        break;
      case 'compile': {
        const output = text(msg.output);
        if (!output) break;
        this.write(session, `[${msg.failed ? 'Derleme hataları' : 'Derleme uyarıları'}]\n`, 'term-system');
        this.write(session, output + (output.endsWith('\n') ? '' : '\n'), msg.failed ? 'term-err' : 'term-warn');
        break;
      }
      case 'out':
        this.write(session, text(msg.data), 'term-out');
        break;
      case 'err':
        this.write(session, text(msg.data), 'term-err');
        break;
      case 'notice':
        this.write(session, `\n[${text(msg.text)}]\n`, 'term-system');
        break;
      case 'image': {
        const data = text(msg.data);
        // Yalnızca geçerli base64 karakterleri kabul edilir
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) break;
        session.figures = [...session.figures, data];
        session.figuresOpen = true; // yeni grafik gelince panel açılır
        break;
      }
      case 'files':
        session.written = parseWrittenFiles(msg.files);
        session.writtenState = 'pending';
        session.writtenUndo = null;
        break;
      case 'result':
        session.finished = true;
        this.showSummary(session, msg as unknown as ResultMessage);
        this.write(session, `\n[Program bitti: ${text(msg.status)}]\n`, 'term-system');
        break;
      case 'error':
        session.finished = true;
        session.badges.status = ['Çalıştırılamadı', 'bg-danger'];
        this.write(session, `[${text(msg.message)}]\n`, 'term-error');
        break;
    }
  }

  private showSummary(session: TerminalSession, r: ResultMessage): void {
    session.badges.status = [r.status, statusCss(r.status)];
    if (!r.compileFailed) {
      session.badges.exit = [`Çıkış kodu: ${r.exitCode ?? '-'}`, 'bg-secondary'];
      session.badges.duration = [`Süre: ${r.durationMs} ms`, 'bg-secondary'];
    }
    if (r.compileDurationMs > 0) session.badges.compile = [`Derleme: ${r.compileDurationMs} ms`, 'bg-secondary'];
    for (const warning of r.warnings ?? []) {
      this.newLineIfNeeded(session);
      this.write(session, `[${warning}]\n`, 'term-warn');
    }
  }

  /** Girdi satırını programa gönderir. Gönderildiyse true. */
  sendLine(line: string): boolean {
    const session = this.current;
    const socket = session.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || session.eofSent) return false;
    socket.send(JSON.stringify({ type: 'input', data: line + '\n' }));
    this.write(session, line + '\n', 'term-input'); // program girdiyi ekrana yazmaz; terminal kendisi gösterir
    // Girdi geçmişi: boş olmayan ve bir öncekinin aynısı olmayan satırlar saklanır (en fazla 50)
    const history = session.history;
    if (line && history[history.length - 1] !== line) {
      history.push(line);
      if (history.length > 50) history.shift();
    }
    session.historyIndex = history.length;
    return true;
  }

  /** ↑ (-1) / ↓ (+1): önceki / sonraki girdi satırı. Geçmiş boşsa null. */
  browseHistory(step: number): string | null {
    const session = this.current;
    const history = session.history;
    if (!history.length) return null;
    session.historyIndex = Math.max(0, Math.min(history.length, session.historyIndex + step));
    return session.historyIndex < history.length ? history[session.historyIndex]! : '';
  }

  sendEof(): void {
    const session = this.current;
    const socket = session.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || session.eofSent) return;
    socket.send(JSON.stringify({ type: 'eof' }));
    this.write(session, '^D\n', 'term-system');
    session.eofSent = true;
  }

  stop(session: TerminalSession = this.current): void {
    const socket = session.socket;
    if (!socket) return;
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'stop' }));
      session.badges.status = ['Durduruluyor…', 'bg-secondary'];
    } else {
      socket.close(); // henüz bağlanmadı: bağlantıyı kapatmak yeterli
    }
  }
}

function statusCss(status: string): string {
  switch (status) {
    case 'Başarılı':
      return 'bg-success';
    case 'Zaman aşımı':
      return 'bg-warning text-dark';
    case 'Durduruldu':
      return 'bg-secondary';
    default:
      return 'bg-danger';
  }
}

function makeSpan(text: string, cls: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = cls;
  span.textContent = text;
  return span;
}

function fragmentOf(parts: Segment[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  let [text, cls] = parts[0]!;
  for (let i = 1; i < parts.length; i++) {
    const [nextText, nextCls] = parts[i]!;
    if (nextCls === cls) text += nextText;
    else {
      fragment.appendChild(makeSpan(text, cls));
      text = nextText;
      cls = nextCls;
    }
  }
  fragment.appendChild(makeSpan(text, cls));
  return fragment;
}

export const terminal = new TerminalManager();
