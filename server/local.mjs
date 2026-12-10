import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createMemoryStore } from 'backyard-connect/adapters/memory';
import { createBackend, createGuestTokenKey, createPassphraseVerifier } from 'backyard-connect/core/server';
import { createFederationHandlers } from 'backyard-connect/federation/server';
import { createRoomsHandler } from 'backyard-connect/rooms/server';
import manifest from '../package.json' with { type: 'json' };
import { bundleWeb } from './build-web.mjs';
import { createAccess } from './access.mjs';
import { createDownloadRoute } from './download.mjs';

const web = name => fileURLToPath(new URL(`../web/${name}`, import.meta.url));
const runtime = resolve(process.env.BACKYARD_RUNTIME_DIR || 'Cricket07-Runtime');
const browserRuntime = process.env.BACKYARD_BROWSER_RUNTIME === '1';
const passphrase = process.env.BACKYARD_OWNER_PASSPHRASE;
const port = Number(process.env.BACKYARD_LOCAL_PORT ?? 8007);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid BACKYARD_LOCAL_PORT.');
if (passphrase && passphrase.length < 12) throw new Error('Set BACKYARD_OWNER_PASSPHRASE to at least 12 characters.');
const remoteOrigins = [...new Set((process.env.BACKYARD_FEDERATION_PEER_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean))];
for (const value of remoteOrigins) {
  const url = URL.parse(value);
  if (!url || url.origin !== value || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || !url.port) {
    throw new Error('Federation peers must be exact HTTP loopback origins with explicit ports.');
  }
}
const federationEnabled = Boolean(passphrase && remoteOrigins.length);
async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

const { outputFiles } = await bundleWeb({ write: false });
const bundles = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const javascript = 'text/javascript; charset=utf-8';
const assets = new Map([
  ['/', [web('index.html'), 'text/html; charset=utf-8']],
  ['/launcher.css', [web('launcher.css'), 'text/css; charset=utf-8']],
  ['/pitch.jpg', [web('pitch.jpg'), 'image/jpeg']],
  ['/loader.js', [web('loader.js'), javascript]],
  ['/audio-worklet.js', [web('audio-worklet.js'), javascript]],
  ['/runtime-sw.js', [web('runtime-sw.js'), javascript]],
  ['/inter-latin.woff2', [web('inter-latin.woff2'), 'font/woff2']],
  ['/inter-latin-ext.woff2', [web('inter-latin-ext.woff2'), 'font/woff2']],
  ['/inter-LICENSE.txt', [web('inter-LICENSE.txt'), 'text/plain; charset=utf-8']],
]);
let runtimeId;
if (!browserRuntime) {
  const wasmFiles = (await readdir(runtime, { withFileTypes: true }))
    .filter(entry => entry.isFile() && /^cricket07(?:\.[a-f0-9]+)?\.wasm$/i.test(entry.name));
  if (wasmFiles.length !== 1) throw new Error('Supply one compatible Cricket 07 WASM file in the runtime directory.');
  const glue = resolve(runtime, 'cricket07.js');
  const wasm = resolve(runtime, wasmFiles[0].name);
  const runtimeHashes = await Promise.all([hashFile(glue), hashFile(wasm)]);
  runtimeId = createHash('sha256').update(JSON.stringify(runtimeHashes)).digest('hex');
  assets.set('/build/cricket07.js', [glue, javascript]);
  assets.set('/build/cricket07.wasm', [wasm, 'application/wasm']);
}
const protectedRuntime = new Set(['/runtime-id', '/build/cricket07.js', '/build/cricket07.wasm']);

const roomsStore = passphrase ? createMemoryStore() : undefined;
const federationStore = federationEnabled ? createMemoryStore() : undefined;
const ownerPassphraseVerifier = passphrase ? await createPassphraseVerifier(passphrase) : undefined;
const backendFor = store => store && createBackend({ store, ownerPassphraseVerifier, guestTokenKey: createGuestTokenKey() });
const roomsBackend = backendFor(roomsStore);
const federationBackend = backendFor(federationStore);
const origins = new Map();
const rateSubjects = new WeakMap();
const rateLimitSubject = request => rateSubjects.get(request) ?? 'loopback';

async function handleApi(incoming, outgoing, origin, pathname, handle) {
  const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
  const request = new Request(`${origin}${pathname}`, {
    method: incoming.method,
    headers: incoming.headers,
    ...(hasBody && { body: Readable.toWeb(incoming), duplex: 'half' }),
  });
  rateSubjects.set(request, incoming.socket.remoteAddress ?? 'loopback');
  const response = await handle(request);
  for (const [header, value] of response.headers) {
    if (header !== 'set-cookie') outgoing.setHeader(header, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
  outgoing.statusCode = response.status;
  outgoing.end(new Uint8Array(await response.arrayBuffer()));
}

const server = createServer(async (incoming, outgoing) => {
  outgoing.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  outgoing.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  outgoing.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  const peers = federationEnabled ? ` ${remoteOrigins.join(' ')}` : '';
  const storage = process.env.DOWNLOAD_SIGNER_URL ? ' https://t3.storage.dev https://*.t3.storage.dev' : '';
  outgoing.setHeader('Content-Security-Policy', `connect-src 'self'${peers}${storage}; worker-src 'self'`);
  outgoing.setHeader('Cache-Control', 'no-store');
  outgoing.setHeader('Referrer-Policy', 'no-referrer');
  const origin = `http://${incoming.headers.host}`;
  if (!origins.has(origin)) {
    outgoing.writeHead(400).end();
    return;
  }
  try {
    const target = new URL(incoming.url, origin);
    if (!incoming.url.startsWith('/') || target.origin !== origin) {
      outgoing.writeHead(400).end();
      return;
    }
    const { routes, access, federationConfig } = origins.get(origin);
    if (routes.has(target.pathname)) {
      const handle = routes.get(target.pathname);
      if (handle) await handleApi(incoming, outgoing, origin, target.pathname, handle);
      else outgoing.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"configuration-unavailable"}');
      return;
    }
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      outgoing.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (protectedRuntime.has(target.pathname) && !await access.authorized(new Headers(incoming.headers))) {
      outgoing.writeHead(401).end();
      return;
    }
    const body = bundles.get(target.pathname) ?? (target.pathname === '/federation-config' ? federationConfig
      : target.pathname === '/runtime-id' && runtimeId ? Buffer.from(runtimeId) : undefined);
    if (body) {
      const contentType = bundles.has(target.pathname) ? javascript
        : target.pathname === '/federation-config' ? 'application/json' : 'text/plain';
      outgoing.writeHead(200, { 'Content-Type': contentType, 'Content-Length': body.byteLength });
      outgoing.end(incoming.method === 'HEAD' ? undefined : body);
      return;
    }
    const asset = assets.get(target.pathname);
    if (!asset) {
      outgoing.writeHead(404).end();
      return;
    }
    const [filename, contentType] = asset;
    outgoing.writeHead(200, { 'Content-Type': contentType, 'Content-Length': (await stat(filename)).size });
    if (incoming.method === 'HEAD') outgoing.end();
    else await pipeline(createReadStream(filename), outgoing);
  } catch {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(500).end();
  }
});
server.on('close', () => { roomsStore?.dispose(); federationStore?.dispose(); });
server.listen(port, '127.0.0.1', () => {
  const listenPort = server.address().port;
  for (const host of ['127.0.0.1', 'localhost']) {
    const origin = `http://${host}:${listenPort}`;
    const rooms = roomsBackend && createRoomsHandler({ backend: roomsBackend, store: roomsStore, origin, rateLimitSubject });
    const federation = federationBackend && createFederationHandlers({
      backend: federationBackend, store: federationStore, origin, rateLimitSubject,
      appId: 'backyard-cricket07', appVersion: manifest.version, allowedRemoteOrigins: remoteOrigins, allowLoopbackHttp: true,
    });
    const access = createAccess({ origin, rooms, roomsBackend, federationBackend });
    const downloadOptions = { origin, authorize: access.authorized };
    const download = createDownloadRoute(downloadOptions);
    const runtimeDownload = browserRuntime && createDownloadRoute({ ...downloadOptions,
      archiveId: process.env.DOWNLOAD_RUNTIME_ARCHIVE_ID?.trim() ?? '' });
    const federationConfig = Buffer.from(JSON.stringify({
      ownerEnabled: Boolean(passphrase), enabled: federationEnabled,
      trustedOrigins: federationEnabled ? remoteOrigins : [], browserRuntime, downloadEnabled: Boolean(download),
      runtimeDownloadEnabled: Boolean(runtimeDownload),
    }));
    const routes = new Map([
      ['/api/owner', access.ownerStatus], ['/api/guest-access', access.grantGuest],
      ['/api/rooms', access.rooms], ['/api/federation', federation?.local], ['/api/federation/peer', federation?.remote],
      ['/api/runtime-access', access.runtimeStatus], ['/api/download', download], ['/api/runtime-download', runtimeDownload],
    ]);
    origins.set(origin, { routes, access, federationConfig });
  }
  console.log(`http://127.0.0.1:${listenPort}/`);
});
