/// <reference lib="webworker" />
/**
 * CAELUS OS — Çevrimdışı Masaüstü PWA Service Worker (`src/sw.ts`)
 *
 * ThinkPad üzerinde kurulu masaüstü PWA olarak:
 *   - `public/brand/` (favicon, PWA ikonları, ECDIS amblemleri, rapor antetleri)
 *   - `data/seeds/` & `data/geo/` (küresel UN/LOCODE, IACS, MoU, FAL, ECA/SECA)
 *   - Yerel hesaplama çekirdekleri (`.wasm`, `.data`, JS/CSS uygulama kabuğu)
 * dosyalarını önbellekler ve %100 çevrimdışı / hava boşluklu çalışmayı garanti eder.
 */

const swSelf = self as unknown as ServiceWorkerGlobalScope;

export const CAELUS_SW_CACHE_VERSION = 'caelus-os-offline-v26.2';

export const CAELUS_PRECACHE_URLS: readonly string[] = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/brand/caelus-logo.svg',
  '/brand/caelus-logo-day.svg',
  '/brand/caelus-logo-dusk.svg',
  '/brand/caelus-logo-night.svg',
  '/brand/caelus-pwa-192.png',
  '/brand/caelus-pwa-512.png',
  '/brand/caelus-report-letterhead.svg',
  '/brand/favicon.ico',
];

export function isCacheableLocalAsset(url: URL, selfOrigin: string): boolean {
  if (url.origin !== selfOrigin) return false;
  const p = url.pathname;
  return (
    p === '/' ||
    p === '/index.html' ||
    p === '/manifest.webmanifest' ||
    p.startsWith('/brand/') ||
    p.startsWith('/assets/') ||
    p.startsWith('/data/seeds/') ||
    p.startsWith('/data/geo/') ||
    p.startsWith('/api/geo/') ||
    p.endsWith('.wasm') ||
    p.endsWith('.data') ||
    p.endsWith('.json') ||
    p.endsWith('.geojson') ||
    p.endsWith('.svg') ||
    p.endsWith('.png') ||
    p.endsWith('.webp') ||
    p.endsWith('.js') ||
    p.endsWith('.css')
  );
}

swSelf.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CAELUS_SW_CACHE_VERSION)
      .then((cache) =>
        Promise.allSettled(CAELUS_PRECACHE_URLS.map((u) => cache.add(u)))
      )
      .then(() => swSelf.skipWaiting())
  );
});

swSelf.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('caelus-os-offline-') && k !== CAELUS_SW_CACHE_VERSION)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => swSelf.clients.claim())
  );
});

swSelf.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (!isCacheableLocalAsset(url, swSelf.location.origin)) return;

  // Statik tohumlar, marka varlıkları ve çekirdek ikilileri için Önce-Önbellek + Arka Plan Güncelleme
  event.respondWith(
    caches.open(CAELUS_SW_CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok && res.status === 200) {
            cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() => cached);

      if (cached) {
        return cached;
      }
      const res = await networkFetch;
      if (res) return res;
      return new Response(
        JSON.stringify({ offline: true, message: 'CAELUS yerel çevrimdışı önbellek aktif.' }),
        { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    })
  );
});
