import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * CONTRACT: the Open-Meteo answers mockOpenMeteo.ts stands in for (contracts/openmeteo-fidelity.json,
 * which the fake builds its bodies from). Open-Meteo is a free third-party API, so this is the one
 * contract spec that is never required: it is fixme when the host is unreachable or throttles us,
 * and fails only when a reachable Open-Meteo answers something the fake does not. Audit:
 * docs/design/TEST-FIDELITY.md.
 */

interface MeteoContract {
  request: Record<string, string>;
  requiredTopLevelKeys: string[];
  currentKeys: string[];
  dailyKeys: string[];
  error: { status: number; keys: string[] };
  corsAllowOrigin: string;
}
const C = JSON.parse(readFileSync(path.resolve(__dirname, '../../contracts/openmeteo-fidelity.json'), 'utf8')) as MeteoContract;
/** Live third-party calls only where asked for: keycloak-flow.yml (CI_KEYCLOAK=1) or E2E_CONTRACT_OPENMETEO=1. */
const OPT_IN = process.env.CI_KEYCLOAK === '1' || process.env.E2E_CONTRACT_OPENMETEO === '1';
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

const query = (extra: Record<string, string>): string =>
  `${ENDPOINT}?${new URLSearchParams({ latitude: '35.68', longitude: '139.65', ...C.request, ...extra })}`;

test.describe('Open-Meteo contract (what mockOpenMeteo encodes)', () => {
  test.beforeEach(async ({ request }) => {
    test.fixme(!OPT_IN, 'opt-in: a live call to a free third-party API (CI_KEYCLOAK=1 or E2E_CONTRACT_OPENMETEO=1)');
    const probe = await request.get(query({ forecast_days: '1' }), { timeout: 10_000 }).catch(() => null);
    test.fixme(!probe || probe.status() === 429 || probe.status() >= 500, 'api.open-meteo.com is unreachable or throttling (third-party; this contract is opt-in)');
  });

  test('a forecast has the keys, days and CORS header the app reads', async ({ request }) => {
    const res = await request.get(query({ forecast_days: '3' }), { headers: { origin: 'https://manudubo.github.io' } });
    test.fixme(res.status() === 429 || res.status() >= 500, 'api.open-meteo.com answered a throttling or server error to this call (third-party)');
    expect(res.status()).toBe(200);
    expect(res.headers()['access-control-allow-origin']).toBe(C.corsAllowOrigin);
    const body = (await res.json()) as Record<string, Record<string, unknown[]> | number>;
    for (const key of C.requiredTopLevelKeys) expect(body).toHaveProperty(key);
    for (const key of C.currentKeys) expect(body['current']).toHaveProperty(key);
    const daily = body['daily'] as Record<string, unknown[]>;
    for (const key of C.dailyKeys) expect(daily[key], `daily.${key}`).toHaveLength(3);
    expect(typeof (body['current'] as unknown as Record<string, unknown>)['temperature_2m']).toBe('number');
    expect(typeof daily['weather_code']![0]).toBe('number');
  });

  test('an explicit start_date..end_date range answers exactly those days', async ({ request }) => {
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const res = await request.get(query({ start_date: start, end_date: end }));
    test.fixme(res.status() === 429 || res.status() >= 500, 'api.open-meteo.com answered a throttling or server error to this call (third-party)');
    expect(res.status()).toBe(200);
    const daily = ((await res.json()) as { daily: { time: string[] } }).daily;
    expect(daily.time).toEqual([start, new Date(Date.parse(start) + 86_400_000).toISOString().slice(0, 10), end]);
  });

  test('a request it refuses is a 400 {error: true, reason} (the fake’s failure body)', async ({ request }) => {
    const res = await request.get(query({ start_date: '2026-05-10', end_date: '2026-05-01' }));
    // The probe above can pass and this call still hit a throttled or failing upstream (seen: 503).
    test.fixme(res.status() === 429 || res.status() >= 500, 'api.open-meteo.com answered a throttling or server error to this call (third-party)');
    expect(res.status()).toBe(C.error.status);
    const body = (await res.json()) as Record<string, unknown>;
    for (const key of C.error.keys) expect(body).toHaveProperty(key);
    expect(body['error']).toBe(true);
    expect(typeof body['reason']).toBe('string');
  });
});
