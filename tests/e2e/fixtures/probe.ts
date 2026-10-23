import type { APIRequestContext, APIResponse } from '@playwright/test';

/**
 * A precondition probe that survives a busy host: up to 3 tries of 5 s, 1 s apart. A single 5 s request failed once in
 * 35 tests on a loaded CI host (the backend was fine, only the probe timed out); a real outage still fails all three.
 */
export async function probe(request: APIRequestContext, url: string): Promise<APIResponse | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await request.get(url, { timeout: 5000 }).catch(() => null);
    if (res?.ok()) return res;
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000));
    else return res;
  }
  return null;
}
