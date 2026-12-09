self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

const types = new Map([
  ['/build/cricket07.js', 'text/javascript; charset=utf-8'],
  ['/build/cricket07.wasm', 'application/wasm'],
]);

async function loadRuntime(request, url) {
  const headers = {
    'Content-Type': types.get(url.pathname),
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const version = url.searchParams.get('runtime');
  if (!/^[a-f0-9]{64}$/.test(version ?? '')) return new Response(null, { status: 404, headers });
  try {
    const permission = await fetch('/api/runtime-access', { cache: 'no-store', credentials: 'same-origin' });
    if (!permission.ok) return new Response(null, { status: permission.status, headers });
    const root = await navigator.storage.getDirectory();
    const runtimes = await root.getDirectoryHandle('cricket07-runtimes');
    const directory = await runtimes.getDirectoryHandle(version);
    const file = await (await directory.getFileHandle(url.pathname.slice('/build/'.length))).getFile();
    return new Response(request.method === 'HEAD' ? null : file, { headers: { ...headers, 'Content-Length': String(file.size) } });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && types.has(url.pathname) && url.searchParams.has('runtime') &&
      (request.method === 'GET' || request.method === 'HEAD')) {
    event.respondWith(loadRuntime(request, url));
  }
});
