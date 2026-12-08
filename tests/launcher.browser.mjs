import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [playwright] = process.argv.slice(2);
if (!playwright) throw new Error('Pass the path to a local Playwright package.');
const { chromium } = createRequire(import.meta.url)(resolve(playwright));
const project = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'cricket-launcher-'));
const realGame = process.env.CRICKET_TEST_GAME_DIR;
const realRuntime = process.env.CRICKET_TEST_RUNTIME_DIR;
const screenshots = process.env.CRICKET_TEST_SCREENSHOTS;
const passphrases = Array.from({ length: 2 }, () => randomBytes(20).toString('hex'));
const children = [];
let browser;

async function ports() {
  const listeners = [createServer(), createServer()];
  try {
    await Promise.all(listeners.map(server => new Promise((done, reject) => {
      server.once('error', reject).listen(0, '127.0.0.1', done);
    })));
    return listeners.map(server => server.address().port);
  } finally {
    for (const server of listeners) server.close();
  }
}

async function listen(port, peer, passphrase, runtime) {
  const processHandle = spawn(process.execPath, ['server/local.mjs'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, BACKYARD_RUNTIME_DIR: runtime, BACKYARD_OWNER_PASSPHRASE: passphrase,
      BACKYARD_FEDERATION_PEER_ORIGINS: peer, BACKYARD_LOCAL_PORT: String(port) },
  });
  children.push(processHandle);
  let timer;
  try {
    await Promise.race([
      once(processHandle.stdout, 'data'),
      once(processHandle, 'exit').then(([code]) => { throw new Error('Server exited with status ' + code); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Server did not start.')), 15000); }),
    ]);
  } finally { clearTimeout(timer); }
}

async function syntheticInputs() {
  const game = join(scratch, 'game');
  const runtime = join(scratch, 'runtime');
  await Promise.all([mkdir(join(game, 'Data'), { recursive: true }), mkdir(join(game, 'Audio'), { recursive: true }), mkdir(runtime)]);
  await Promise.all([
    writeFile(join(game, 'game.exe'), 'Folder selection test fixture'),
    writeFile(join(game, 'Data', 'data.gob'), 'Data fixture'),
    writeFile(join(game, 'Audio', 'fixture.txt'), 'Audio fixture'),
    writeFile(join(runtime, 'cricket07.js'), '// No game runtime in the UI fixture'),
    writeFile(join(runtime, 'cricket07.wasm'), 'Served-file authorization fixture'),
  ]);
  return { game, runtime };
}

const visible = (page, selector) => page.locator(selector).waitFor({ state: 'visible' });
async function textIs(page, selector, value) {
  await page.waitForFunction(({ selector, value }) => document.querySelector(selector)?.textContent.includes(value), { selector, value });
}
async function install(page, game) {
  await visible(page, '#pick');
  await page.locator('#folder').setInputFiles(game);
  await textIs(page, '#install-title', 'Game Installed and Ready');
  assert.equal(await page.locator('#download-game').isVisible(), false);
}
async function unlock(page, passphrase) {
  await page.locator('#owner-passphrase').fill(passphrase);
  await page.locator('#unlock').click();
  await visible(page, '#view-home');
}
async function screenshot(page, name) {
  if (screenshots) await page.screenshot({ path: join(screenshots, name + '.jpg'), type: 'jpeg', quality: 84, fullPage: true });
}
async function authorize(page) {
  const response = await page.request.get(new URL('/api/owner', page.url()).href);
  return (await response.json()).authorized;
}
async function runtimeStatus(page, asset = '/build/cricket07.wasm') {
  const response = await page.request.head(new URL(asset, page.url()).href);
  return response.status();
}
async function api(page, endpoint, data, headers = {}) {
  const url = new URL(endpoint, page.url());
  return page.request.post(url.href, { data, headers: { origin: url.origin, ...headers } });
}

async function captureHashes(context) {
  await context.addInitScript(() => {
    const NativePeer = window.RTCPeerConnection;
    window.testHashes = {};
    const capture = channel => {
      channel.addEventListener('message', ({ data }) => {
        if (!(data instanceof ArrayBuffer) || new Uint8Array(data, 0, 1)[0] !== 2) return;
        const packet = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 1)));
        if (packet.type === 'frames') for (const [, frame, lo, hi] of packet.h) {
          if (frame === 60 || frame === 120) window.testHashes[frame] = [lo, hi];
        }
      });
      return channel;
    };
    window.RTCPeerConnection = class extends NativePeer {
      constructor(options) {
        super(options);
        this.addEventListener('datachannel', ({ channel }) => capture(channel));
      }
      createDataChannel(...args) { return capture(super.createDataChannel(...args)); }
    };
  });
}
async function playMatch(host, guest) {
  await host.locator('#rooms-start').click();
  try {
    await Promise.all([host, guest].map(page => page.waitForFunction(() => window.recomp?._netplay_status(0) > 180, null, { timeout: 85000 })));
  } catch (error) {
    const state = await Promise.all([host, guest].map(page => page.evaluate(() => ({
      screen: document.querySelector('.view:not(.hidden) h1')?.textContent,
      boot: document.querySelector('#boot-msg')?.textContent,
      notice: ['#rooms-notice', '#auth-message', '#rooms-message', '#rooms-lobby-error']
        .map(selector => document.querySelector(selector)?.textContent).filter(Boolean),
      frame: window.recomp?._netplay_status(0),
      gameStatus: document.querySelector('#netstatus')?.textContent,
    }))));
    throw new Error('Game did not reach the running check. ' + JSON.stringify(state), { cause: error });
  }
  const frames = await Promise.all([host, guest].map(page => page.evaluate(() => ({
    frame: window.recomp._netplay_status(0), desync: window.recomp._netplay_status(2), hashes: window.testHashes,
  }))));
  for (const frame of [60, 120]) {
    assert(frames[0].hashes[frame] && frames[1].hashes[frame]);
    assert.deepEqual(frames[0].hashes[frame], frames[1].hashes[frame]);
  }
  assert(frames.every(state => state.desync === 0));
  await guest.keyboard.press('KeyS');
  await host.keyboard.press('KeyS');
  console.log('Both runtimes advanced with matching hashes at frames 60 and 120 and zero desyncs.');
  await guest.locator('#rooms-end').click();
  await visible(host, '#view-home');
}

async function readyPair(host, guest) {
  await Promise.all([host.locator('#rooms-ready').click(), guest.locator('#rooms-ready').click()]);
  try { await Promise.all([host, guest].map(page => textIs(page, '#lobby-compatibility', 'Files and runtime match'))); }
  catch (error) {
    const status = await Promise.all([host, guest].map(page => page.locator('.lobby-details').innerText()));
    throw new Error(status.join('\n\n'), { cause: error });
  }
  await host.waitForFunction(() => !document.querySelector('#rooms-start').disabled);
  assert.equal(await guest.locator('#rooms-start').isVisible(), false);
  await textIs(host, '#lobby-connection', 'Direct P2P');
  assert.match(await host.locator('#lobby-latency').textContent(), /\d+ ms/);
}

async function createMatch(page, mode) {
  await page.locator('#go-online').click();
  await page.locator('[data-create="' + mode + '"]').click();
  await visible(page, '#rooms-invite');
  return page.locator('#rooms-invite').inputValue();
}

try {
  if (Boolean(realGame) !== Boolean(realRuntime)) throw new Error('Provide both game folder and runtime directory for the real gameplay smoke test.');
  const { game, runtime } = realGame ? { game: resolve(realGame), runtime: resolve(realRuntime) } : await syntheticInputs();
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const serverPorts = await ports();
  const origins = serverPorts.map(port => 'http://127.0.0.1:' + port);
  await Promise.all(serverPorts.map((port, index) => listen(port, origins[1 - index], passphrases[index], runtime)));
  browser = await chromium.launch({ channel: 'chrome', headless: !realGame, args: ['--allow-loopback-in-peer-connection'] });
  const contexts = await Promise.all([browser.newContext({ viewport: { width: 1360, height: 900 } }),
    browser.newContext({ viewport: { width: 1360, height: 900 } }),
    browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })]);
  const [ownerContext] = contexts;
  if (realGame) await Promise.all(contexts.slice(0, 2).map(captureHashes));
  else await Promise.all(contexts.map(context => context.addInitScript(() => {
    // This run exercises the launcher and real SDK transport without running the synthetic runtime.
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => ({}) } });
  })));
  const [host, guest, mobile] = await Promise.all(contexts.map(context => context.newPage()));
  const pageErrors = [];
  const external = [];
  for (const page of [host, guest, mobile]) {
    page.on('pageerror', error => {
      pageErrors.push(error.message);
      if (realGame) console.error('Page error:', error.message);
    });
    if (realGame) {
      page.on('console', message => {
        if (/\[netplay\]|\bAborted\b|^OPFS|RuntimeError/.test(message.text())) console.log(message.text());
      });
      page.on('response', response => {
        const asset = new URL(response.url()).pathname;
        if (asset.startsWith('/build/') && response.status() >= 400) console.error('Runtime request:', asset, response.status());
      });
    }
    await page.route('**/*', route => {
      if (origins.includes(new URL(route.request().url()).origin)) return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
  }
  await Promise.all([host, guest, mobile].map(page => page.goto(origins[0])));
  await host.locator('#unlock').waitFor();
  await screenshot(host, 'unlock');
  await mobile.locator('#unlock').waitFor();
  await screenshot(mobile, 'mobile-unlock');
  assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await host.locator('#play').isVisible(), false);
  assert.equal(await guest.evaluate(() => window.recomp), undefined);
  for (const asset of ['/build/cricket07.wasm', '/build/cricket07.js', '/runtime-id']) assert.equal(await runtimeStatus(guest, asset), 401);
  assert.equal((await api(guest, '/api/rooms', { action: 'create' })).status(), 401);
  assert.equal((await api(guest, '/api/federation', { action: 'authorize' })).status(), 401);
  await host.locator('#show-passphrase').click();
  assert.equal(await host.locator('#owner-passphrase').getAttribute('type'), 'text');
  await host.locator('#owner-passphrase').fill('incorrect passphrase');
  await host.locator('#unlock').click();
  await textIs(host, '#auth-message', 'incorrect');
  assert.equal(await host.locator('#owner-passphrase').getAttribute('type'), 'password');
  await unlock(host, passphrases[0]);
  assert.equal(await authorize(host), true);
  assert.equal(await runtimeStatus(host), 200);
  await host.reload();
  await visible(host, '#view-home');
  assert(await host.locator('#play').isDisabled());
  await host.locator('#download-game').click();
  await textIs(host, '#install-feedback', 'Choose a folder');
  assert(await host.locator('#pick').isVisible());
  await screenshot(host, 'main-menu');
  await install(host, game);
  await host.reload();
  await visible(host, '#view-home');
  await textIs(host, '#install-title', 'Game Installed and Ready');
  console.log('Owner authentication, remembered session, download placeholder, folder import, and storage reuse passed.');

  await host.locator('#go-online').click();
  await visible(host, '#view-online');
  await screenshot(host, 'multiplayer');
  await host.locator('[data-create="rooms"]').click();
  await visible(host, '#rooms-invite');
  const roomsCode = await host.locator('#rooms-invite').inputValue();
  await ownerContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: origins[0] });
  await host.locator('#copy-code').click();
  await textIs(host, '#copy-code', 'Copied!');
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), roomsCode);
  await host.locator('#copy-website').click();
  await textIs(host, '#copy-website', 'Copied!');
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), origins[0]);
  await host.locator('#copy-invite').click();
  await textIs(host, '#copy-invite', 'Copied!');
  const inviteLink = await host.evaluate(() => navigator.clipboard.readText());
  assert.equal(new URLSearchParams(new URL(inviteLink).hash.slice(1)).get('invite'), roomsCode);
  await guest.locator('#guest-join').click();
  await guest.locator('#rooms-code').fill('Invalid code');
  await guest.locator('#rooms-join').click();
  await textIs(guest, '#rooms-message', 'invalid or expired');
  await guest.goto(inviteLink);
  await visible(guest, '#view-join');
  assert.equal(new URL(guest.url()).hash, '');
  assert.equal(await guest.locator('#rooms-code').inputValue(), roomsCode);
  await guest.locator('#rooms-join').click();
  await visible(guest, '#view-lobby');
  await visible(host, '#view-lobby');
  assert.equal(await authorize(guest), false);
  assert.equal(await runtimeStatus(guest), 200);
  assert.equal((await api(guest, '/api/rooms', { action: 'create' })).status(), 401);
  assert.equal((await api(guest, '/api/federation', { action: 'authorize' })).status(), 401);
  assert.equal((await api(guest, '/api/guest-access', {}, { origin: origins[1] })).status(), 403);
  assert(await guest.locator('#rooms-ready').isDisabled());
  assert(await host.locator('#rooms-start').isDisabled());
  assert.equal(await guest.locator('#owner-nav').isVisible(), false);
  await mobile.locator('#guest-join').click();
  await mobile.locator('#rooms-code').fill(roomsCode);
  await mobile.locator('#rooms-join').click();
  await textIs(mobile, '#rooms-message', 'already has a guest');
  await screenshot(guest, 'guest-lobby');
  await install(guest, game);
  await readyPair(host, guest);
  if (realGame) await playMatch(host, guest);
  else {
    await guest.locator('#rooms-leave').click();
    await visible(host, '#view-home');
  }
  assert.equal(await runtimeStatus(guest), 401);
  console.log('Shared Backyard code, invite link, guest-only install, authorization, readiness, and cleanup passed.');

  await guest.goto(origins[1]);
  await unlock(guest, passphrases[1]);
  await install(guest, game);
  const federationCode = await createMatch(host, 'federation');
  assert(federationCode.startsWith('BYC1.'));
  await guest.locator('#go-online').click();
  await guest.locator('[data-join="federation"]').click();
  await guest.locator('#rooms-code').fill(federationCode);
  await guest.locator('#rooms-join').click();
  await visible(guest, '#view-lobby');
  await visible(host, '#view-lobby');
  assert.equal(new URL(guest.url()).origin, origins[1]);
  await readyPair(host, guest);
  if (realGame) await playMatch(host, guest);
  else {
    await guest.locator('#rooms-leave').click();
    await visible(host, '#view-home');
  }
  console.log('Connect Backyards joined from a separately authenticated website and reused the common lobby.');

  if (realGame) {
    await host.locator('#play').click();
    await host.waitForFunction(() => window.recomp?._c07_frames_drawn() > 10, null, { timeout: 65000 });
    await host.keyboard.press('KeyS');
    await host.waitForFunction(() => {
      const { wasmMemory, _c07_audio_ring } = window.recomp;
      return Atomics.load(new Uint32Array(wasmMemory.buffer), (_c07_audio_ring() >>> 2) + 1) > 0;
    });
    console.log('Authenticated solo play rendered frames and produced audio.');
    await host.reload();
  }

  await visible(host, '#view-home');
  await host.locator('#manage-files').click();
  await host.locator('#remove-game').click();
  await host.locator('#remove-dialog button[value="cancel"]').click();
  assert.match(await host.locator('#install-title').textContent(), /Ready/);
  await host.locator('#remove-game').click();
  await host.locator('#remove-dialog button[value="remove"]').click();
  await textIs(host, '#install-title', 'Game Not Installed');
  await host.locator('#logout').click();
  await visible(host, '#view-auth');
  await host.goto(origins[0] + '/?autoplay');
  await visible(host, '#view-auth');
  assert.equal(await authorize(host), false);
  assert.equal(await runtimeStatus(host), 401);
  assert.equal(await host.evaluate(() => window.recomp), undefined);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(external, []);
  console.log('Settings confirmation, logout, and unauthenticated autoplay denial passed.');
} finally {
  await browser?.close();
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
  }
  await rm(scratch, { recursive: true, force: true });
}
