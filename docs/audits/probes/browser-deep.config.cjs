// Run from repository root after building the isolated frontend as documented.
module.exports = {
  testDir: __dirname,
  testMatch: 'browser-deep.spec.ts',
  timeout: 15000,
  workers: 1,
  outputDir: '/tmp/travelmap-browser-deep-results',
  reporter: 'line',
  use: {
    baseURL: 'http://localhost:5176/PruebaMapJapan/',
    headless: true,
    serviceWorkers: 'block',
    launchOptions: process.env.AUDIT_CHROMIUM ? { executablePath: process.env.AUDIT_CHROMIUM } : {},
  },
  webServer: {
    command: 'npm run preview --workspace=frontend -- --outDir /tmp/browser-deep-dist --port 5176 --strictPort',
    cwd: require('node:path').resolve(__dirname, '../../..'),
    url: 'http://localhost:5176/PruebaMapJapan/',
    reuseExistingServer: false,
  },
};
