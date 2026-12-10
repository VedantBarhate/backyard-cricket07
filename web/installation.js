import { BlobReader, ERR_UNSAFE_FILENAME, ZipReader } from '@zip.js/zip.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const markerFile = '.installed.json';
const pointerFile = '.cricket07-install.json';
const slots = ['rcgame', 'rcgame-alt'];
const storageLock = 'cricket07-game-files';
const maxBytes = 2 * 1024 ** 3;
const maxRuntimeBytes = 128 * 1024 ** 2;
const maxEntries = 10_000;
const maxMetadataBytes = 16 * 1024 ** 2;
const mb = bytes => Math.round(bytes / 1e6);
const encoder = new TextEncoder();

async function readJson(directory, name) {
  try {
    return JSON.parse(await (await (await directory.getFileHandle(name)).getFile()).text());
  } catch (error) {
    if (error.name === 'NotFoundError') return null;
    throw error;
  }
}

async function writeJson(directory, name, value) {
  const writer = await (await directory.getFileHandle(name, { create: true })).createWritable();
  try {
    await writer.write(JSON.stringify(value));
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

async function remove(directory, name, options) {
  try { await directory.removeEntry(name, options); }
  catch (error) { if (error.name !== 'NotFoundError') throw error; }
}

async function activeName(root) {
  const pointer = await readJson(root, pointerFile).catch(error => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return slots.includes(pointer?.directory) ? pointer.directory : slots[0];
}

export async function activeGameName() {
  return activeName(await navigator.storage.getDirectory());
}

export async function gameDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(await activeName(root));
}

export async function readInstallation() {
  if (!navigator.storage?.getDirectory) throw new Error('This browser cannot store the game files.');
  try {
    const dir = await gameDir();
    const marker = await readJson(dir, markerFile);
    if (!marker?.version) return null;
    const data = await dir.getDirectoryHandle('Data');
    if (!(await (await data.getFileHandle('data.gob')).getFile()).size) return null;
    await dir.getDirectoryHandle('Audio');
    for await (const [name, entry] of dir.entries()) {
      if (entry.kind === 'file' && name.toLowerCase().endsWith('.exe') && (await entry.getFile()).size) return marker;
    }
    return null;
  } catch (error) {
    if (error instanceof SyntaxError || ['NotFoundError', 'TypeMismatchError'].includes(error.name)) return null;
    throw error;
  }
}

function withFiles(mode, operation) {
  if (!navigator.locks) throw new Error('This browser cannot safely manage the game files.');
  return navigator.locks.request(storageLock, { mode, ifAvailable: true }, lock => {
    if (!lock) throw new Error('Close other Cricket tabs that are playing or installing and try again.');
    return operation();
  });
}

export function lockInstalledFiles() {
  const ready = Promise.withResolvers();
  const end = Promise.withResolvers();
  const release = () => {
    window.removeEventListener('pagehide', release);
    end.resolve();
  };
  window.addEventListener('pagehide', release, { once: true });
  withFiles('shared', async () => {
    ready.resolve(release);
    await end.promise;
  }).catch(error => {
    release();
    ready.reject(error);
  });
  return ready.promise;
}

export async function withInstalledFiles(operation) {
  const release = await lockInstalledFiles();
  try { return await operation(); }
  catch (error) { release(); throw error; }
}

export function removeGame() {
  return withFiles('exclusive', async () => {
    const root = await navigator.storage.getDirectory();
    await remove(root, await activeName(root), { recursive: true });
    await remove(root, pointerFile);
    for (const slot of slots) await remove(root, slot, { recursive: true });
  });
}

function validatePath(path) {
  if (typeof path !== 'string' || path.length > 1024 || /[\\:\x00-\x1f\x7f]/.test(path)) {
    throw new Error('The archive contains an unsafe file path.');
  }
  const parts = path.split('/');
  if (parts.length > 32 || parts.some(part => !part || part === '.' || part === '..' || part.length > 255)) {
    throw new Error('The archive contains an unsafe file path.');
  }
}

async function fileHandle(directory, path) {
  const parts = path.split('/');
  for (const folder of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(folder, { create: true });
  return directory.getFileHandle(parts.at(-1), { create: true });
}

function hasGame(entries) {
  return entries.some(({ path, size }) => size && !path.includes('/') && path.toLowerCase().endsWith('.exe')) &&
    entries.some(({ path, size }) => size && path === 'Data/data.gob') &&
    entries.some(({ path, size }) => size && path.startsWith('Audio/'));
}

function prepareEntries(entries, allowWrapper) {
  for (const { path } of entries) validatePath(path);
  if (allowWrapper && !hasGame(entries)) {
    const wrapper = entries[0]?.path.split('/')[0];
    if (wrapper && entries.every(({ path }) => path.startsWith(wrapper + '/'))) {
      entries = entries.map(entry => ({ ...entry, path: entry.path.slice(wrapper.length + 1) }));
    }
  }
  entries = entries.filter(({ path }) => path !== markerFile);
  if (!hasGame(entries)) throw new Error('Select the Cricket 07 files containing the game executable, Data/data.gob and Audio.');
  const files = new Set();
  const folders = new Map();
  for (const { path, size } of entries) {
    const key = path.toLowerCase();
    if (files.has(key) || folders.has(key) || !Number.isSafeInteger(size) || size < 0) {
      throw new Error('The game files contain duplicate paths or invalid sizes.');
    }
    files.add(key);
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      const folderKey = prefix.toLowerCase();
      if (files.has(folderKey) || (folders.has(folderKey) && folders.get(folderKey) !== prefix)) {
        throw new Error('The game files contain conflicting folder paths.');
      }
      folders.set(folderKey, prefix);
    }
  }
  return entries;
}

async function requireSpace(bytes) {
  const { usage, quota } = await navigator.storage.estimate();
  if (Number.isFinite(quota) && Number.isFinite(usage) && bytes > quota - usage) {
    throw new Error('This browser has insufficient storage for the game files.');
  }
}

async function installEntries(root, entries, report, signal, phase, limit) {
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  if (total > limit || !Number.isSafeInteger(total)) throw new Error('The extracted game would exceed the storage limit.');
  const current = await activeName(root);
  let next = current;
  try {
    await root.getDirectoryHandle(current);
    next = slots.find(name => name !== current);
  } catch (error) { if (error.name !== 'NotFoundError') throw error; }
  await remove(root, next, { recursive: true });
  await requireSpace(total);
  const dir = await root.getDirectoryHandle(next, { create: true });
  let installed = 0;
  let committed = false;
  let lastReport = 0;
  try {
    for (const entry of entries) {
      signal?.throwIfAborted();
      const writer = await (await fileHandle(dir, entry.path)).createWritable();
      try {
        await entry.write(writer, count => {
          installed += count;
          if (Date.now() - lastReport > 150 || installed === total) {
            report(phase + ' · ' + mb(installed) + ' of ' + mb(total) + ' MB', installed / total);
            lastReport = Date.now();
          }
        });
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
    }
    const manifest = entries.map(({ path, size }) => path + ':' + size).sort().join('\n');
    await writeJson(dir, markerFile, { version: bytesToHex(sha256(encoder.encode(manifest))).slice(0, 12) });
    signal?.throwIfAborted();
    await writeJson(root, pointerFile, { directory: next });
    committed = true;
    if (current !== next) await remove(root, current, { recursive: true }).catch(() => {});
  } finally {
    if (!committed) await remove(root, next, { recursive: true }).catch(() => {});
  }
}

export function importFolder(files, report) {
  return withFiles('exclusive', async () => {
    const root = await navigator.storage.getDirectory();
    await navigator.storage.persist?.();
    const entries = prepareEntries(files.map(file => ({
      path: file.webkitRelativePath.split('/').slice(1).join('/'),
      size: file.size,
      write: async (writer, progress) => { await writer.write(file); progress(file.size); },
    })));
    await installEntries(root, entries, report, undefined, 'Importing files', Infinity);
  });
}

class BoundedZipReader extends BlobReader {
  readUint8Array(offset, length) {
    if (!Number.isSafeInteger(length) || length < 0 || length > maxMetadataBytes) {
      throw new Error('The ZIP directory is too large.');
    }
    return super.readUint8Array(offset, length);
  }
}

async function withZipEntries(file, signal, install) {
  const reader = new ZipReader(new BoundedZipReader(file), { strictness: 'strict' });
  try {
    const entries = [];
    let count = 0;
    for await (const entry of reader.getEntriesGenerator({ signal })) {
      signal?.throwIfAborted();
      if (++count > maxEntries) throw new Error('The ZIP contains too many entries.');
      if (entry.directory) {
        validatePath(entry.filename.replace(/\/$/, ''));
        continue;
      }
      if (entry.encrypted) throw new Error('Encrypted ZIP files are unsupported.');
      entries.push({
        path: entry.filename, size: entry.uncompressedSize,
        write: async (writer, progress) => {
          let bytes = 0;
          await entry.getData(new WritableStream({
            async write(chunk) {
              signal?.throwIfAborted();
              bytes += chunk.byteLength;
              if (bytes > entry.uncompressedSize) throw new Error('The ZIP entry exceeds its declared size.');
              await writer.write(chunk);
              progress(chunk.byteLength);
            },
          }), { useWebWorkers: false, checkSignature: true, strictness: 'strict', signal });
          if (bytes !== entry.uncompressedSize) throw new Error('The ZIP entry size was incorrect.');
        },
      });
    }
    await install(entries);
  } catch (error) {
    if (error.message === ERR_UNSAFE_FILENAME) throw new Error('The archive contains an unsafe file path.');
    throw error;
  } finally { await reader.close(); }
}

function extractZip(root, file, report, signal) {
  if (file.size > maxBytes) throw new Error('This ZIP exceeds the 2 GiB archive limit.');
  report('Checking the ZIP…');
  return withZipEntries(file, signal, entries =>
    installEntries(root, prepareEntries(entries, true), report, signal, 'Extracting files', maxBytes));
}

export function importZip(file, report, signal) {
  return withFiles('exclusive', async () => {
    const root = await navigator.storage.getDirectory();
    await navigator.storage.persist?.();
    await extractZip(root, file, report, signal);
  });
}

async function requestDownload(endpoint, signal) {
  const reply = await fetch(endpoint, { method: 'POST', cache: 'no-store', signal });
  if (reply.status === 401) throw new Error('Your session expired. Unlock or join the match again.');
  if (reply.status === 429) throw new Error('Too many downloads. Try again in a moment.');
  if (!reply.ok) {
    const details = await reply.json().catch(() => null);
    if (details?.error === 'download-deployment-not-approved') {
      throw new Error('This site needs download approval. Ask the site owner or import your own files.');
    }
    if (details?.error === 'download-identity-unavailable') {
      throw new Error('Vercel deployment identity is unavailable. Ask the site owner or import your own files.');
    }
    throw new Error('Automatic downloads are unavailable. Try again or import your own files.');
  }
  return reply.json();
}

function downloadArchive(type, endpoint, sizeLimit, install, report, signal) {
  return withFiles('exclusive', async () => {
    const root = await navigator.storage.getDirectory();
    await navigator.storage.persist?.();
    const name = '.cricket07-download.zip';
    await remove(root, name);
    try {
      report('Requesting the ' + type + ' archive…');
      let { downloadUrl, archive } = await requestDownload(endpoint, signal);
      const download = async () => {
        try {
          return await fetch(downloadUrl, { credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer',
            cache: 'no-store', redirect: 'error', signal });
        } catch (error) {
          if (signal?.aborted) throw error;
          throw new Error('This site could not read the Tigris ' + type + ' download. Try again or use manual import.');
        }
      };
      let reply = await download();
      if ([401, 403].includes(reply.status)) {
        await reply.body?.cancel();
        ({ downloadUrl, archive } = await requestDownload(endpoint, signal));
        reply = await download();
      }
      if (!reply.ok || !reply.body) throw new Error('Could not download the archive. Try again or import your own files.');
      if (!Number.isSafeInteger(archive?.sizeBytes) || archive.sizeBytes < 1 || archive.sizeBytes > sizeLimit) {
        await reply.body.cancel();
        throw new Error('The download exceeds the archive limit or has an invalid size.');
      }
      await requireSpace(archive.sizeBytes);
      const handle = await root.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      const hash = sha256.create();
      let received = 0;
      let lastReport = 0;
      try {
        report('Downloading ' + type + ' · 0%', 0);
        for await (const chunk of reply.body) {
          signal?.throwIfAborted();
          received += chunk.byteLength;
          if (received > archive.sizeBytes) throw new Error('The download exceeded its expected size.');
          hash.update(chunk);
          await writer.write(chunk);
          if (Date.now() - lastReport > 150 || received === archive.sizeBytes) {
            const fraction = received / archive.sizeBytes;
            report('Downloading ' + type + ' · ' + Math.floor(fraction * 100) + '%', fraction);
            lastReport = Date.now();
          }
        }
        if (received !== archive.sizeBytes || bytesToHex(hash.digest()) !== archive.sha256) {
          throw new Error('The downloaded ZIP failed its size or SHA-256 check.');
        }
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      signal?.throwIfAborted();
      await install(root, await handle.getFile(), report, signal);
    } finally { await remove(root, name).catch(() => {}); }
  });
}

export function downloadGame(report, signal) {
  return downloadArchive('game', '/api/download', maxBytes, extractZip, report, signal);
}

const runtimePointer = '.cricket07-runtime.json';
const runtimeDirectory = 'cricket07-runtimes';
const runtimeId = /^[a-f0-9]{64}$/;
const wasmName = /^cricket07(?:\.[a-f0-9]+)?\.wasm$/i;

async function hashFile(file) {
  const hash = sha256.create();
  for await (const chunk of file.stream()) hash.update(chunk);
  return bytesToHex(hash.digest());
}

async function storeRuntime(root, files, signal) {
  const glue = files.find(file => file.name === 'cricket07.js');
  const wasmFiles = files.filter(file => wasmName.test(file.name));
  const wasm = wasmFiles[0];
  if (!glue || wasmFiles.length !== 1) throw new Error('Select the folder with cricket07.js and one Cricket 07 WASM file.');
  if (!glue.size || glue.size + wasm.size > maxRuntimeBytes ||
      !(await glue.slice(0, 1024 * 1024).text()).includes('createC07') ||
      bytesToHex(new Uint8Array(await wasm.slice(0, 8).arrayBuffer())) !== '0061736d01000000') {
    throw new Error('The selected files are not a compatible Cricket 07 browser runtime pair.');
  }
  const version = bytesToHex(sha256(encoder.encode(JSON.stringify(await Promise.all([hashFile(glue), hashFile(wasm)])))));
  signal?.throwIfAborted();
  const versions = await root.getDirectoryHandle(runtimeDirectory, { create: true });
  const directory = await versions.getDirectoryHandle(version, { create: true });
  for (const [name, file] of [['cricket07.js', glue], ['cricket07.wasm', wasm]]) {
    signal?.throwIfAborted();
    const writer = await (await directory.getFileHandle(name, { create: true })).createWritable();
    try {
      await writer.write(file);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => {});
      throw error;
    }
  }
  signal?.throwIfAborted();
  await writeJson(root, runtimePointer, { version });
  return version;
}

export function importRuntime(files) {
  return withFiles('exclusive', async () => storeRuntime(await navigator.storage.getDirectory(), files));
}

function extractRuntime(root, file, report, signal) {
  report('Checking the runtime ZIP…');
  return withZipEntries(file, signal, async entries => {
    if (entries.length !== 2 || !entries.some(entry => entry.path === 'cricket07.js') ||
        !entries.some(entry => wasmName.test(entry.path))) {
      throw new Error('The runtime ZIP must contain cricket07.js and its matching WASM file at the ZIP root.');
    }
    const totalSize = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (!Number.isSafeInteger(totalSize) || totalSize > maxRuntimeBytes ||
        entries.some(entry => !Number.isSafeInteger(entry.size) || entry.size < 1)) {
      throw new Error('The extracted runtime exceeds its size limit or is incomplete.');
    }
    await requireSpace(totalSize);
    const files = [];
    for (const entry of entries) {
      const parts = [];
      await entry.write({ write: chunk => parts.push(chunk.slice()) }, () => {});
      files.push(new File(parts, entry.path));
    }
    await storeRuntime(root, files, signal);
  });
}

export function downloadRuntime(report, signal) {
  return downloadArchive('runtime', '/api/runtime-download', maxRuntimeBytes, extractRuntime, report, signal);
}

export async function installedRuntime() {
  try {
    const root = await navigator.storage.getDirectory();
    const version = (await readJson(root, runtimePointer))?.version;
    if (typeof version !== 'string' || !runtimeId.test(version)) return null;
    const versions = await root.getDirectoryHandle(runtimeDirectory);
    const directory = await versions.getDirectoryHandle(version);
    await Promise.all(['cricket07.js', 'cricket07.wasm'].map(name => directory.getFileHandle(name)));
    return version;
  } catch (error) {
    if (error instanceof SyntaxError || error.name === 'NotFoundError') return null;
    throw error;
  }
}

export async function enableRuntimeWorker() {
  if (!navigator.serviceWorker) throw new Error('This browser cannot load a locally supplied browser runtime.');
  await navigator.serviceWorker.register('/runtime-sw.js');
  if (navigator.serviceWorker.controller) return;
  await new Promise((resolve, reject) => {
    const changed = () => {
      if (!navigator.serviceWorker.controller) return;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', changed);
      resolve();
    };
    const timer = setTimeout(() => {
      navigator.serviceWorker.removeEventListener('controllerchange', changed);
      reject(new Error('Reload the page to enable the installed runtime.'));
    }, 10_000);
    navigator.serviceWorker.addEventListener('controllerchange', changed);
    changed();
  });
}
