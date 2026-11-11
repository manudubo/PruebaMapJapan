/**
 * Browser floor of the production build (mobile modernisation, package B).
 *
 * Single source for `build.target` and `build.cssTarget` in vite.config.ts and for the floor test
 * (tests/build-target.test.ts), so the three cannot drift. It mirrors the `browserslist` field of
 * package.json (iOS >= 16, Chrome >= 100, Firefox >= 115, Samsung >= 20 = Chromium 106).
 *
 * esbuild has no `samsung` target: Samsung Internet 20 is Chromium 106, above `chrome100`, so
 * `chrome100` already covers it. Safari 16 is the iOS 16 floor (it accepts top-level await, which the
 * app's dynamic-import chunks use, so no chunk needs lowering).
 */
export const BUILD_TARGET = ['es2022', 'safari16', 'chrome100', 'firefox115', 'edge100'] as const;

/** The strictest single target the floor test replays over the built chunks. */
export const FLOOR_TARGET = 'safari16';
