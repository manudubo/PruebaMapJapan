/**
 * Regenerates `frontend/public-assets.lock.json` (npm run lock:public). Run it after ADDING a file to `frontend/public/`
 * or after RENAMING one; never to bless changed content under an existing name (rename the file instead, see
 * build/publicAssets.ts).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashPublicAssets } from '../build/publicAssets';

const root = resolve(__dirname, '..');
const lock = hashPublicAssets(resolve(root, 'public'));
writeFileSync(resolve(root, 'public-assets.lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
console.log(`public-assets.lock.json: ${Object.keys(lock).length} files`);
