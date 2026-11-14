import { execSync } from 'node:child_process';
for (const c of ['vanilla', 'preact', 'lit', 'svelte', 'solid']) {
  console.log('build', c);
  execSync('npx vite build', { stdio: 'inherit', env: { ...process.env, CAND: c } });
}
