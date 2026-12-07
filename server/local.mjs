import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createMemoryStore } from 'backyard-connect/adapters/memory';
import { createBackend, createGuestTokenKey, createPassphraseVerifier } from 'backyard-connect/core/server';
import { createRoomsHandler } from 'backyard-connect/rooms/server';
import { build } from 'esbuild';

const web = name => fileURLToPath(new URL(`../web/${name}`, import.meta.url));
const runtime = resolve(process.env.BACKYARD_RUNTIME_DIR || 'Cricket07-Runtime');
const passphrase = process.env.BACKYARD_OWNER_PASSPHRASE;
const port = Number(process.env.BACKYARD_LOCAL_PORT ?? 8007);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid BACKYARD_LOCAL_PORT.');
if (passphrase && passphrase.length < 12) throw new Error('Set BACKYARD_OWNER_PASSPHRASE to at least 12 characters.');

const wasmFiles = (await readdir(runtime, { withFileTypes: true }))
  .filter(entry => entry.isFile() && /^cricket07(?:\.[a-f0-9]+)?\.wasm$/i.test(entry.name));
if (wasmFiles.length !== 1) throw new Error('Supply one compatible Cricket 07 WASM file in the runtime directory.');
const glue = resolve(runtime, 'cricket07.js');
const wasm = resolve(runtime, wasmFiles[0].name);

async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

const runtimeHashes = await Promise.all([hashFile(glue), hashFile(wasm)]);
const runtimeId = createHash('sha256').update(JSON.stringify(runtimeHashes)).digest('hex');
const { outputFiles } = await build({ entryPoints: [web('rooms-ui.js')], bundle: true, format: 'esm', write: false });
const javascript = 'text/javascript; charset=utf-8';
const assets = new Map([
  ['/', [web('index.html'), 'text/html; charset=utf-8']],
  ['/loader.js', [web('loader.js'), javascript]],
  ['/audio-worklet.js', [web('audio-worklet.js'), javascript]],
  ['/inter-latin.woff2', [web('inter-latin.woff2'), 'font/woff2']],
  ['/inter-latin-ext.woff2', [web('inter-latin-ext.woff2'), 'font/woff2']],
  ['/inter-LICENSE.txt', [web('inter-LICENSE.txt'), 'text/plain; charset=utf-8']],
  ['/build/cricket07.js', [glue, javascript]],
  ['/build/cricket07.wasm', [wasm, 'application/wasm']],
]);

const store = passphrase ? createMemoryStore() : undefined;
const backend = store && createBackend({ store, ownerPassphraseVerifier: await createPassphraseVerifier(passphrase), guestTokenKey: createGuestTokenKey() });
const origins = new Map();
const rateSubjects = new WeakMap();

async function handleRooms(incoming, outgoing, origin) {
  const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
  const request = new Request(`${origin}/api/rooms`, {
    method: incoming.method,
    headers: incoming.headers,
    ...(hasBody && { body: Readable.toWeb(incoming), duplex: 'half' }),
  });
  rateSubjects.set(request, incoming.socket.remoteAddress ?? 'loopback');
  const response = await origins.get(origin)(request);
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
  outgoing.setHeader('Content-Security-Policy', "connect-src 'self'; worker-src 'self'");
  outgoing.setHeader('Cache-Control', 'no-store');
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
    if (target.pathname === '/api/rooms') {
      if (backend) await handleRooms(incoming, outgoing, origin);
      else outgoing.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"configuration-unavailable"}');
      return;
    }
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      outgoing.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const body = target.pathname === '/rooms-ui.js' ? outputFiles[0].contents
      : target.pathname === '/runtime-id' ? Buffer.from(runtimeId) : undefined;
    if (body) {
      outgoing.writeHead(200, { 'Content-Type': target.pathname === '/rooms-ui.js' ? javascript : 'text/plain', 'Content-Length': body.byteLength });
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
server.on('close', () => store?.dispose());
server.listen(port, '127.0.0.1', () => {
  const listenPort = server.address().port;
  for (const host of ['127.0.0.1', 'localhost']) {
    const origin = `http://${host}:${listenPort}`;
    origins.set(origin, backend && createRoomsHandler({ backend, store, origin, rateLimitSubject: request => rateSubjects.get(request) ?? 'loopback' }));
  }
  console.log(`http://127.0.0.1:${listenPort}/`);
});
