/*
 * Service Worker «دفتر عدل‌بندی»: بعد از اولین باز شدن، دفتر بی‌اینترنت هم کامل باز می‌شود.
 *
 * محدوده‌اش فقط /baleday/ است و به کش سامانه (rugs-static-…) دست نمی‌زند. هیچ دادهٔ کاربر این‌جا نیست: فرش‌ها در
 * IndexedDB هستند و /api هرگز کش نمی‌شود.
 *
 * شمارهٔ نسخه و فهرست فایل‌ها را vite.baleday.config.ts هنگام ساخت می‌گذارد (اثر محتوای فایل‌ها)، پس هر انتشار تازه
 * این فایل را عوض می‌کند و مرورگر خودش نسخهٔ نو را می‌گیرد.
 */
const PREFIX = 'baleday-';
const CACHE = PREFIX + '__BALEDAY_VERSION__';
const FILES = ['__BALEDAY_FILES__'];
const SCOPE = new URL('./', self.location.href);
const INDEX = new URL('index.html', SCOPE).href;
/** اینترنتِ نیمه‌جانِ انبار نباید صفحه را معطل کند. */
const NETWORK_WAIT_MS = 4000;

// یا همهٔ فایل‌های یک نسخه کش می‌شوند یا هیچ‌کدام؛ صفحهٔ نیمه‌کاره بدتر از نسخهٔ قبلی است.
// skipWaiting عمداً نیست: تا پنجره‌ای با نسخهٔ قبلی باز است فایل‌هایش پاک نمی‌شوند.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(FILES.map((file) => new Request(new URL(file, SCOPE), { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  const isPage = url.pathname === SCOPE.pathname || url.pathname === new URL(INDEX).pathname;
  event.respondWith(isPage ? page() : asset(request));
});

/** صفحه: اول شبکه تا نسخهٔ نو همان بار اول دیده شود؛ شبکه نبود، کند بود یا خطا داد، نسخهٔ کش‌شده. */
async function page() {
  const cached = await (await caches.open(CACHE)).match(INDEX);
  const network = fetch(INDEX, { cache: 'no-cache' });
  if (!cached) return network;
  try {
    const late = new Promise((_, reject) => setTimeout(reject, NETWORK_WAIT_MS));
    const response = await Promise.race([network, late]);
    return response.ok ? response : cached;
  } catch {
    return cached;
  }
}

/** بقیه نامشان اثر محتواست، پس کش همیشه درست است؛ فایل نسخهٔ نوتر که این‌جا نیست از شبکه می‌آید. */
async function asset(request) {
  return (await (await caches.open(CACHE)).match(request)) ?? fetch(request);
}
