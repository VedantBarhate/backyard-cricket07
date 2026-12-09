const encoder = new TextEncoder();
const chunkSize = 4 * 1024 * 1024;

async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function fingerprintFiles(directory, prefix, manifest) {
  for await (const [name, entry] of directory.entries()) {
    if (!prefix && name === '.installed.json') continue;
    const relativePath = `${prefix}${name}`;
    if (entry.kind === 'directory') {
      await fingerprintFiles(entry, `${relativePath}/`, manifest);
      continue;
    }
    const file = await entry.getFile();
    const hashes = [];
    for (let start = 0; start < file.size; start += chunkSize) {
      hashes.push(await digest(await file.slice(start, start + chunkSize).arrayBuffer()));
    }
    manifest.push([relativePath, file.size, await digest(encoder.encode(hashes.join('')))]);
  }
}

export async function buildFingerprint(directory, runtime) {
  if (!runtime) {
    const response = await fetch('/runtime-id');
    if (!response.ok) throw new Error('Could not identify the local runtime.');
    runtime = await response.text();
  }
  if (!/^[a-f0-9]{64}$/.test(runtime)) throw new Error('Invalid runtime fingerprint.');
  const manifest = [];
  await fingerprintFiles(directory, '', manifest);
  if (!manifest.some(([name]) => name.toLowerCase().endsWith('.exe'))) throw new Error('Import a compatible game folder first.');
  manifest.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return digest(encoder.encode(JSON.stringify(['cricket07-rooms-1', runtime, manifest])));
}
