import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

const [playwright] = process.argv.slice(2);
if (!playwright) throw new Error('Pass the path to a local Playwright package.');
const project = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = createRequire(import.meta.url)(playwright);
const gameZip = process.env.CRICKET_TEST_GAME_ZIP;
const runtimeFolder = process.env.CRICKET_TEST_RUNTIME_DIR;
if (Boolean(gameZip) !== Boolean(runtimeFolder)) throw new Error('Provide both the authorized ZIP and runtime directory.');
const passphrase = randomBytes(20).toString('hex');
const downloadOrigin = 'https://fixture.t3.storage.dev';
const child = spawn(process.execPath, ['server/local.mjs'], {
  cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, BACKYARD_LOCAL_PORT: '0', BACKYARD_BROWSER_RUNTIME: '1', BACKYARD_OWNER_PASSPHRASE: passphrase,
    BACKYARD_FEDERATION_PEER_ORIGINS: '', DOWNLOAD_SIGNER_URL: 'https://signer.example/api/download',
    DOWNLOAD_SIGNER_TOKEN: 'x'.repeat(43), DOWNLOAD_RUNTIME_ARCHIVE_ID: 'cricket07-runtime-v1' },
});
const exit = once(child, 'exit');
let browser;
let timer;

async function archive(entries) {
  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  for (const [name, value] of entries) {
    await zip.add(name, typeof value === 'string' ? new TextReader(value) : new Uint8ArrayReader(value));
  }
  return Buffer.from(await (await zip.close()).arrayBuffer());
}

const files = [['Cricket07/game.exe', 'fixture exe'], ['Cricket07/Data/data.gob', 'fixture data'],
  ['Cricket07/Audio/audio.ogg', 'fixture audio'], ['Cricket07/.installed.json', '{"version":"marker-to-ignore"}']];

try {
  const [line] = await Promise.race([
    once(child.stdout, 'data'),
    exit.then(() => { throw new Error('The test site closed before starting.'); }),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Test site startup timed out.')), 15000); }),
  ]);
  clearTimeout(timer);
  const origin = new URL(line.toString().trim()).origin;
  browser = await chromium.launch({ channel: 'chrome', headless: !gameZip });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (gameZip) {
    page.on('console', message => {
      if (message.type() === 'error') console.log('Browser:', message.text().slice(0, 180));
    });
  }
  await page.goto(origin + '/?mute');
  await page.locator('#owner-passphrase').fill(passphrase);
  await page.locator('#unlock').click();
  await page.locator('#install-card').waitFor();
  assert.equal((await page.request.get(origin + '/build/cricket07.wasm')).status(), 404);
  assert.equal(await page.locator('#pick-runtime').isVisible(), false);

  const runtimeEntries = runtimeFolder
    ? await Promise.all((await readdir(runtimeFolder))
      .filter(name => name === 'cricket07.js' || /^cricket07(?:\.[a-f0-9]+)?\.wasm$/i.test(name))
      .map(async name => [name, await readFile(join(runtimeFolder, name))]))
    : [['cricket07.js', 'const createC07 = () => {};'], ['cricket07.wasm', Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)]];
  const runtimeZip = await archive(runtimeEntries);
  let runtimeCalls = 0;
  let runtimeBody = gameZip ? runtimeZip : await archive([...runtimeEntries, ['extra.js', 'unexpected']]);
  await page.route(origin + '/api/runtime-download', route => route.fulfill({ json: {
    downloadUrl: downloadOrigin + '/runtime.zip?test-signature=fixture',
    archive: { id: 'cricket07-runtime-v1', sizeBytes: runtimeBody.length,
      sha256: createHash('sha256').update(runtimeBody).digest('hex') },
  } }));
  await page.route(downloadOrigin + '/runtime.zip?*', route => {
    assert.equal(route.request().headers().authorization, undefined);
    assert.equal(route.request().headers().cookie, undefined);
    runtimeCalls++;
    return route.fulfill({ body: runtimeBody, headers: { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/zip' } });
  });

  if (gameZip && runtimeFolder) {
    await page.locator('#game-zip').setInputFiles(gameZip);
    await page.getByText('Game Installed and Ready').waitFor({ timeout: 100000 });
    await page.getByText('Runtime installed in this browser.').waitFor({ state: 'attached', timeout: 100000 });
    assert.equal(runtimeCalls, 1);
    const runtimeResponses = [];
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/build/')) {
        runtimeResponses.push({ status: response.status(), fromWorker: response.fromServiceWorker() });
      }
    });
    await page.locator('#play').click();
    try {
      await page.waitForFunction(() => window.recomp?._c07_frames_drawn() > 10, null, { timeout: 90000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        status: document.querySelector('#status').textContent, boot: document.querySelector('#boot-msg').textContent,
        notice: document.querySelector('#rooms-notice').textContent, worker: Boolean(navigator.serviceWorker.controller),
      }));
      throw new Error('Browser runtime did not render. ' + JSON.stringify({ state, runtimeResponses, errors }), { cause: error });
    }
    assert(runtimeResponses.length >= 2 && runtimeResponses.every(response => response.status === 200 && response.fromWorker));
    console.log('The authorized local game ZIP and automatically downloaded JS/WASM launched Solo through the service worker.');
  } else {
    const safe = await archive(files);
    const unsafe = await archive([...files, ['../outside.bin', 'outside']]);
    let invalidDigest = true;
    const signingStarted = Promise.withResolvers();
    const releaseSigning = Promise.withResolvers();
    let holdSigning = true;
    let downloadCalls = 0;
    await page.route(origin + '/api/download', async route => {
      if (holdSigning) {
        holdSigning = false;
        signingStarted.resolve();
        await releaseSigning.promise;
        await route.abort().catch(() => {});
        return;
      }
      await route.fulfill({ json: {
        downloadUrl: downloadOrigin + '/fixture.zip?test-signature=fixture',
        archive: { id: 'cricket07-lite-v1', sizeBytes: safe.length,
          sha256: invalidDigest ? '0'.repeat(64) : createHash('sha256').update(safe).digest('hex') },
      } });
    });
    await page.route(downloadOrigin + '/fixture.zip?*', route => {
      assert.equal(route.request().headers().authorization, undefined);
      assert.equal(route.request().headers().cookie, undefined);
      downloadCalls++;
      return route.fulfill({ body: safe, headers: { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/zip' } });
    });
    await page.locator('#download-game').click();
    try {
      await signingStarted.promise;
      await page.locator('#cancel-install').click();
      await page.getByText('Installation cancelled. You can try again.').waitFor();
    } finally { releaseSigning.resolve(); }
    await page.locator('#download-game').click();
    await page.getByText('The downloaded ZIP failed its size or SHA-256 check.').waitFor();
    assert.equal(await page.locator('#play').isDisabled(), true);
    invalidDigest = false;
    await page.locator('#download-game').click();
    await page.getByText('The runtime ZIP must contain', { exact: false }).waitFor();
    await page.getByText('Game Files Installed').waitFor();
    assert.equal(downloadCalls, 2);
    assert.equal(runtimeCalls, 1);
    assert.equal(await page.locator('#play').isDisabled(), true);
    assert.equal(await page.locator('#pick-runtime').isVisible(), true);
    runtimeBody = runtimeZip;
    await page.getByRole('button', { name: 'Download Runtime' }).click();
    await page.getByText('Game Installed and Ready').waitFor();
    assert.equal(runtimeCalls, 2);
    assert.equal(downloadCalls, 2);
    assert.equal(await page.locator('#play').isEnabled(), true);
    await page.locator('#manage-files').click();
    await page.locator('#game-zip').setInputFiles({ name: 'unsafe.zip', mimeType: 'application/zip', buffer: unsafe });
    await page.getByText('The archive contains an unsafe file path.').waitFor();
    await page.getByText('Game Installed and Ready').waitFor();
    await page.reload();
    await page.getByText('Game Installed and Ready').waitFor();
    assert.equal(await page.locator('#play').isEnabled(), true);
    assert.equal(runtimeCalls, 2);
    console.log('Automatic game and runtime installation, cancellation, retry, ZIP validation and OPFS reuse passed.');
  }
  assert.deepEqual(errors, []);
} finally {
  clearTimeout(timer);
  await browser?.close();
  if (child.exitCode === null && child.signalCode === null) child.kill();
  await exit;
}
