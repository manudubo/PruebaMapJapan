#!/usr/bin/env node
// Regenerates the PWA / favicon PNGs (PWA-01) from the TPlan logo (frontend/src/assets/brand/tplan-logo.svg).
//   node scripts/generate-pwa-icons.mjs     (needs the `playwright` package resolvable and a Chromium)
// Warm paper background, ink logo. "any" icons: logo about 78% wide; maskable: about 58% wide so it stays inside the
// central 80% circle (the OS crops the rest). The logo is wide (about 2.6:1), so it is centred with padding.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const svg = readFileSync(resolve(here, '../frontend/src/assets/brand/tplan-logo.svg'), 'utf8');
const PAPER = '#f6f3ee';
const INK = '#14110f';
const targets = [
  ['icons/icon-192.png', 192, 0.78],
  ['icons/icon-512.png', 512, 0.78],
  ['icons/icon-maskable-512.png', 512, 0.58],
  ['icons/apple-touch-icon.png', 180, 0.78],
  ['icons/favicon-48.png', 48, 0.9],
];
const browser = await chromium.launch();
for (const [name, size, frac] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<style>html,body{margin:0;background:${PAPER}}div{width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;color:${INK}}svg{width:${size * frac}px;height:auto}</style><div>${svg}</div>`,
  );
  writeFileSync(resolve(here, '../frontend/public/', name), await page.screenshot({ type: 'png' }));
  await page.close();
}
await browser.close();
