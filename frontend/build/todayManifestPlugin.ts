import type { Plugin } from 'vite';
import { resolve } from 'path';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { isTodayEnabled } from '../src/modules/todayFlag';

/** The manifest shortcut of the in-trip Today view (public/manifest.json): dashboard.html?today=1. */
export const TODAY_SHORTCUT_URL = './dashboard.html?today=1';

/**
 * With VITE_FEATURE_TODAY off the app must behave as before, and that includes the launcher: the "Hoy" shortcut is
 * removed from the built manifest (the other shortcuts stay). On, the manifest is left untouched. Pure for tests.
 */
export function manifestForToday(manifestJson: string, enabled: boolean): string {
  if (enabled) return manifestJson;
  const manifest = JSON.parse(manifestJson) as { shortcuts?: Array<{ url?: string }> };
  if (!Array.isArray(manifest.shortcuts)) return manifestJson;
  manifest.shortcuts = manifest.shortcuts.filter((s) => s.url !== TODAY_SHORTCUT_URL);
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Must come before swVersionPlugin in the plugin list: that one hashes dist (manifest included) into the cache name. */
export function todayManifestPlugin(): Plugin {
  let outDir = 'dist';
  let enabled = true;
  return {
    name: 'today-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      enabled = isTodayEnabled((config.env as Record<string, string | undefined>)['VITE_FEATURE_TODAY'] ?? '');
    },
    closeBundle() {
      const file = resolve(outDir, 'manifest.json');
      if (enabled || !existsSync(file)) return;
      writeFileSync(file, manifestForToday(readFileSync(file, 'utf8'), enabled));
    },
  };
}
