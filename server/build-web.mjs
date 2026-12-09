import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const web = new URL('../web/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
export const staticFiles = [
  'index.html', 'launcher.css', 'pitch.jpg', 'loader.js', 'audio-worklet.js',
  'inter-latin.woff2', 'inter-latin-ext.woff2', 'inter-LICENSE.txt', 'runtime-sw.js',
];
export function bundleWeb(options = {}) {
  return build({
    entryPoints: ['rooms-ui.js', 'installation.js'].map(name => fileURLToPath(new URL(name, web))),
    outdir: fileURLToPath(output), bundle: true, format: 'esm', ...options,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mkdir(output, { recursive: true });
  await Promise.all(staticFiles.map(name => copyFile(new URL(name, web), new URL(name, output))));
  await bundleWeb();
}
