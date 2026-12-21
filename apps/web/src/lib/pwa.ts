// Kurulmuş uygulamanın (PWA) açılışları: Windows'ta bir dosyada "Birlikte aç → Online Compiler" (manifest
// file_handlers) ve görev çubuğu kısayolları (manifest shortcuts, /?dil=python). Uygulama zaten açıksa yeni pencere
// açılmaz (launch_handler: focus-existing); açılış açık pencereye window.launchQueue üzerinden gelir.
//
// Açılışlar editör hazır olana kadar bekletilir: editör sayfası setLaunchHandler ile karşılayıcısını verir. Başka
// bir sayfadaysa (Hesabım ...) önce editöre geçilir.
import { goto } from '$app/navigation';

export type LaunchItem = { kind: 'files'; files: File[] } | { kind: 'language'; slug: string };

interface LaunchParams {
  readonly targetURL?: string;
  readonly files: readonly FileSystemFileHandle[];
}

interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

const pending: LaunchItem[] = [];
let handler: ((item: LaunchItem) => void) | null = null;
let started = false;

/** Uygulama açılınca bir kez çağrılır; tarayıcıda (kurulmamışken) launchQueue yoksa hiçbir şey yapmaz. */
export function startLaunchHandling(): void {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  if (started || !queue) return;
  started = true;
  queue.setConsumer((params) => void receive(params));
}

async function receive(params: LaunchParams): Promise<void> {
  if (params.files.length) {
    const files = await Promise.all(params.files.map((handle) => handle.getFile()));
    deliver({ kind: 'files', files });
    return;
  }
  const slug = params.targetURL ? new URL(params.targetURL).searchParams.get('dil') : null;
  if (slug) deliver({ kind: 'language', slug });
}

function deliver(item: LaunchItem): void {
  if (handler) {
    handler(item);
    return;
  }
  pending.push(item);
  if (window.location.pathname !== '/') void goto('/');
}

/** Editör sayfası hazır olunca karşılayıcısını verir (bekleyen açılışlar hemen işlenir); ayrılırken null verir. */
export function setLaunchHandler(next: ((item: LaunchItem) => void) | null): void {
  handler = next;
  if (!next) return;
  for (const item of pending.splice(0)) next(item);
}
