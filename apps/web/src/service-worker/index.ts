// Service worker: siteyi yüklenebilir uygulama (PWA) yapar ve açılışı hızlandırır. SvelteKit kendisi kaydeder.
//
// - Derlenmiş paketler (/_app/immutable) ve static/ dosyaları sürüm adlı bir önbelleğe alınır, oradan sunulur.
//   Yeni sürüm yayınlanınca (her derlemede `version` değişir) yeni önbellek kurulur, eskisi silinir.
// - Sayfalar (HTML) her zaman ağdan istenir; ağ yoksa önbellekteki 200.html (SPA kabuğu) döner.
//   Kod çalıştırma sunucuda olduğu için çevrimdışı yalnızca arayüz açılır.
// - /api, /ws, başka sitelere giden ve GET olmayan istekler hiç ellenmez (oturum, AI akışı, terminal).
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { dev, version } from '$app/env';

const CACHE = `oc-${version}`;

// Manifest'teki yollar göreli gelir ("_app/immutable/...", "favicon.svg"); service worker sitenin kökünde durduğu
// için kendi adresine göre çözülüp "/..." yapılır.
const toPath = (relative: string): string => new URL(relative, self.location.href).pathname;
const SHELL = toPath('200.html');

// Büyük ve nadiren kullanılan dosyalar (Northwind veritabanı) önceden indirilmez; istenirse ağdan gelir.
// Geliştirmede hiçbir şey önbelleğe alınmaz (static/ dosyalarındaki değişiklik hemen görünsün).
const PRECACHE = dev
  ? []
  : [
      ...immutable.map((file) => toPath(file.path)),
      ...assets.filter((file) => !file.path.startsWith('samples/')).map((file) => toPath(file.path)),
    ];
const PRECACHED = new Set(PRECACHE);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE);
      // SPA kabuğu yalnızca derlemede vardır (geliştirmede Vite sunar); yoksa çevrimdışı yedeği olmaz.
      if (!dev) await cache.add(SHELL).catch(() => undefined);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;

  if (PRECACHED.has(url.pathname)) {
    event.respondWith(fromCache(request));
  } else if (request.mode === 'navigate') {
    event.respondWith(page(request));
  }
});

async function fromCache(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) ?? fetch(request);
}

// Sayfalar önbelleğe yazılmaz (her /s/<kod> ayrı kayıt olurdu); hepsi aynı SPA kabuğuyla açılabildiği için çevrimdışı
// yedek tek bir 200.html'dir.
async function page(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const shell = await caches.match(SHELL, { cacheName: CACHE });
    if (shell) return shell;
    throw error;
  }
}
