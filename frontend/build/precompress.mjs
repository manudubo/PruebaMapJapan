/**
 * Pre-compress a built site (Build and delivery, package Q): next to every text file of `dist/`,
 * write `<file>.br` (Brotli quality 11), `<file>.zst` (Zstandard level 19, Node 22.15+) and
 * `<file>.gz` (gzip level 9). Caddy's `file_server { precompressed br zstd gzip }` then serves the
 * sidecar the browser accepts, with no CPU spent per request and a better ratio than the on-the-fly
 * `encode` (Brotli q11 is about 13% smaller than gzip on this app's up-front JS).
 *
 * The originals are never touched (the service worker version and the CSP hashes are taken from
 * them at build time, before this runs), and a sidecar is written only when it is smaller than the
 * original, so an incompressible file simply has none and Caddy serves it as is. Images, fonts and
 * other already-compressed formats are skipped.
 *
 * Run by deploy/selfhost/frontend/Dockerfile after `vite build`, never by the GitHub Pages build
 * (Pages compresses on its own and would only host dead files):  node build/precompress.mjs dist
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** Text formats worth compressing. Everything else (avif, webp, jpg, png, woff2) is already compressed. */
export const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.xml', '.txt', '.webmanifest']);

/** Below this a sidecar saves nothing worth a second file. */
export const MIN_BYTES = 256;

const SIDECAR = /\.(br|zst|gz)$/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** One encoder per format; zstd is left out on a Node without it (older than 22.15). */
function encoders() {
  const list = [
    { ext: '.br', run: (buf) => zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }) },
    { ext: '.gz', run: (buf) => zlib.gzipSync(buf, { level: 9 }) },
  ];
  if (typeof zlib.zstdCompressSync === 'function' && zlib.constants.ZSTD_c_compressionLevel !== undefined) {
    list.splice(1, 0, { ext: '.zst', run: (buf) => zlib.zstdCompressSync(buf, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } }) });
  }
  return list;
}

/** Compress every eligible file under `dir`; returns what was written, for the log and the tests. */
export function precompressDir(dir) {
  const written = [];
  const formats = encoders();
  for (const file of walk(dir)) {
    if (SIDECAR.test(file) || !COMPRESSIBLE.has(path.extname(file).toLowerCase())) continue;
    const buf = fs.readFileSync(file);
    if (buf.length < MIN_BYTES) continue;
    for (const { ext, run } of formats) {
      const out = run(buf);
      if (out.length >= buf.length) continue;
      fs.writeFileSync(file + ext, out);
      written.push({ file: path.relative(dir, file) + ext, bytes: out.length, original: buf.length });
    }
  }
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) {
    console.error('usage: node precompress.mjs <dist directory>');
    process.exit(1);
  }
  const written = precompressDir(dir);
  const by = (ext) => written.filter((w) => w.file.endsWith(ext));
  const sum = (list) => list.reduce((n, w) => n + w.bytes, 0);
  console.log(`precompress: ${by('.br').length} .br (${sum(by('.br'))} B), ${by('.zst').length} .zst (${sum(by('.zst'))} B), ${by('.gz').length} .gz (${sum(by('.gz'))} B) in ${dir}`);
  if (written.length === 0) {
    console.error('precompress: nothing was written, is this a build directory?');
    process.exit(1);
  }
}
