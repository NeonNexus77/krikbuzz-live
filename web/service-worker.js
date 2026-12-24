// The service worker. It keeps the website's own files, so that the page opens
// without a network. It never keeps anything from /api or /ws, so no login,
// chat or score is in it. The build fills in the two lines below.
const VERSION = '__VERSION__';
const FILES = __FILES__;

const CACHE = `krikbuzz-${VERSION}`;
const PAGE = '/index.html';
const PAGE_WAIT_MS = 3000;

self.addEventListener('install', (event) => {
  // "reload": take each file from the server, not from the browser's own cache.
  const requests = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

// We never call skipWaiting. A new version starts only when no page of the old
// one is open, so deleting the old files here cannot break an open page.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names.filter((n) => n.startsWith('krikbuzz-') && n !== CACHE).map((n) => caches.delete(n)),
      ),
    ),
  );
});

const stored = (request) => caches.match(request, { ignoreVary: true });

// The network first, so that nobody online is ever left on an old version. The
// stored page is used if the server is slow, unreachable or broken.
async function page(request) {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), PAGE_WAIT_MS);
  try {
    const response = await fetch(request.url, { signal: limit.signal });
    if (response.status < 500) return response;
    return (await stored(PAGE)) ?? response;
  } catch {
    return (await stored(PAGE)) ?? fetch(request);
  } finally {
    clearTimeout(timer); // only the first answer is timed, not the whole page
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (request.mode === 'navigate') {
    if (url.pathname === '/' || url.pathname === PAGE) event.respondWith(page(request));
  } else if (url.pathname.startsWith('/assets/')) {
    // The name of these files changes with their content: stored is as good.
    event.respondWith(stored(request).then((hit) => hit ?? fetch(request)));
  } else if (FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await stored(request)) ?? Response.error()));
  }
});
