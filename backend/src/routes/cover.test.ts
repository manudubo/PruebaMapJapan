import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

// Real routes + real Postgres; only JWT verification is faked (ARCH-03).
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import app from '../index';
import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, insertTrip, insertUser, resetDb, testEnv, testPool } from '../test-utils/db';
import { COVER_MAX_BYTES, COVER_QUOTA_BYTES } from '../validation/cover-image';

beforeEach(resetDb);
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../test-utils/fixtures/${name}`, import.meta.url).pathname));
const WEBP = fixture('cover.webp');
const JPEG = fixture('cover.jpg');

/** A request with a raw body (the shared `call` helper only sends JSON). */
async function raw(method: string, path: string, opts: { sub?: string; body?: Uint8Array; type?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.sub) headers['x-test-sub'] = opts.sub;
  if (opts.type) headers['Content-Type'] = opts.type;
  return app.request(path, { method, headers, body: opts.body }, testEnv());
}

async function world() {
  const owner = await insertUser({ keycloak_id: 'owner', email: 'owner@example.com', name: 'owner' });
  const editor = await insertUser({ keycloak_id: 'editor', email: 'editor@example.com', name: 'editor' });
  const viewer = await insertUser({ keycloak_id: 'viewer', email: 'viewer@example.com', name: 'viewer' });
  const stranger = await insertUser({ keycloak_id: 'stranger', email: 'stranger@example.com', name: 'stranger' });
  const trip = await insertTrip(owner.id);
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer']] as const) {
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by) VALUES ($1, $2, $3, 'accepted', $4)`,
      [trip.id, user.id, role, owner.id],
    );
  }
  return { owner, stranger, trip: trip.id };
}

const C = (trip: number) => `/api/trips/${trip}/cover`;
const upload = (trip: number, sub: string, body: Uint8Array = WEBP, type = 'image/webp') => raw('PUT', C(trip), { sub, body, type });
async function row(sql: string, params: unknown[] = []) {
  return (await testPool().query(sql, params)).rows;
}

describe('PUT /api/trips/:id/cover', () => {
  it('stores a WebP, points the trip at it and returns the version (no bytes in the trip row)', async () => {
    const { trip } = await world();
    const res = await upload(trip, 'owner');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { cover_version: string; bytes: number } };
    expect(body.data.cover_version).toMatch(/^[0-9a-f]{16}$/);
    expect(body.data.bytes).toBe(WEBP.length);
    const [stored] = await row('SELECT content_type, version, octet_length(data)::int AS n, width, height FROM trip_covers WHERE trip_id = $1', [trip]);
    expect(stored).toEqual({ content_type: 'image/webp', version: body.data.cover_version, n: WEBP.length, width: 640, height: 360 });
    const [t] = await row('SELECT cover_version, cover_image_url FROM trips WHERE id = $1', [trip]);
    expect(t).toEqual({ cover_version: body.data.cover_version, cover_image_url: null });
  });

  it('replaces the previous picture, and an uploaded picture replaces a link', async () => {
    const { trip } = await world();
    await testPool().query('UPDATE trips SET cover_image_url = $1 WHERE id = $2', ['https://upload.wikimedia.org/a.jpg', trip]);
    const a = (await (await upload(trip, 'owner')).json()) as { data: { cover_version: string } };
    expect((await row('SELECT cover_image_url FROM trips WHERE id = $1', [trip]))[0]).toEqual({ cover_image_url: null });
    const b = (await (await upload(trip, 'owner', JPEG, 'image/jpeg')).json()) as { data: { cover_version: string } };
    expect(b.data.cover_version).not.toBe(a.data.cover_version);
    expect(await row('SELECT content_type FROM trip_covers')).toEqual([{ content_type: 'image/jpeg' }]);
  });

  it('401 without a token; 404 for a stranger and a missing trip; 403 for an editor and a viewer; nothing is written', async () => {
    const { trip } = await world();
    expect((await upload(trip, '')).status).toBe(401);
    expect((await upload(trip, 'stranger')).status).toBe(404);
    expect((await upload(99999, 'owner')).status).toBe(404);
    for (const sub of ['editor', 'viewer']) {
      const res = await upload(trip, sub);
      expect(res.status, sub).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'insufficient_role' });
    }
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
  });

  it('refuses what is not a WebP or JPEG whatever it claims, with a code the client can show', async () => {
    const { trip } = await world();
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.padEnd(120));
    const cases: Array<[Uint8Array, string, number, string]> = [
      [svg, 'image/svg+xml', 415, 'cover_unsupported_type'],
      [svg, 'image/webp', 415, 'cover_unsupported_type'],
      [WEBP, 'image/jpeg', 415, 'cover_type_mismatch'],
      [WEBP.subarray(0, 100), 'image/webp', 422, 'cover_malformed'],
      [new Uint8Array(0), 'image/webp', 400, 'cover_empty'],
    ];
    for (const [body, type, status, code] of cases) {
      const res = await upload(trip, 'owner', body, type);
      expect({ status: res.status, code: ((await res.json()) as { code: string }).code }, `${type} ${code}`).toEqual({ status, code });
    }
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
  });

  it('refuses a picture over the cap with 413 cover_too_large, and a far bigger body too, before storing anything', async () => {
    const { trip } = await world();
    const over = new Uint8Array(COVER_MAX_BYTES + 1);
    over.set(WEBP.subarray(0, 60));
    for (const body of [over, new Uint8Array(COVER_MAX_BYTES * 5)]) {
      const res = await upload(trip, 'owner', body);
      expect(res.status).toBe(413);
      expect(await res.json()).toMatchObject({ code: 'cover_too_large', max_bytes: COVER_MAX_BYTES });
    }
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
  });

  it('caps what one owner keeps in total; replacing a cover does not count the old one twice', async () => {
    const { owner, trip } = await world();
    const other = await insertTrip(owner.id);
    // Fill the quota with one stored cover on another trip, straight in the database.
    await testPool().query(
      `INSERT INTO trip_covers (trip_id, content_type, data, width, height, version) VALUES ($1, 'image/jpeg', $2, 640, 360, $3)`,
      [other.id, Buffer.alloc(131072), 'a'.repeat(16)],
    );
    const filler = COVER_QUOTA_BYTES - 131072 - WEBP.length + 1;
    const stuffing = Math.ceil(filler / 131072);
    for (let i = 0; i < stuffing; i++) {
      const t = await insertTrip(owner.id);
      await testPool().query(
        `INSERT INTO trip_covers (trip_id, content_type, data, width, height, version) VALUES ($1, 'image/jpeg', $2, 640, 360, $3)`,
        [t.id, Buffer.alloc(131072), 'b'.repeat(16)],
      );
    }
    const res = await upload(trip, 'owner');
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: 'cover_quota_exceeded' });
    // Removing one of the other covers makes room again.
    await testPool().query('DELETE FROM trip_covers WHERE trip_id = $1', [other.id]);
    expect((await upload(trip, 'owner')).status).toBe(200);
    expect((await upload(trip, 'owner', JPEG, 'image/jpeg')).status).toBe(200);
  });
});

describe('GET /api/trips/:id/cover', () => {
  it('serves the exact bytes with a fixed image type, ETag and hardening headers, to the owner and every collaborator', async () => {
    const { trip } = await world();
    const { data } = (await (await upload(trip, 'owner')).json()) as { data: { cover_version: string } };
    for (const sub of ['owner', 'editor', 'viewer']) {
      const res = await raw('GET', `${C(trip)}?v=${data.cover_version}`, { sub });
      expect(res.status, sub).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/webp');
      expect(res.headers.get('etag')).toBe(`"${data.cover_version}"`);
      expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(WEBP);
    }
  });

  it('is cached for good only under the URL that names the current version; any other URL must revalidate', async () => {
    const { trip } = await world();
    const { data } = (await (await upload(trip, 'owner')).json()) as { data: { cover_version: string } };
    for (const query of ['', '?v=0000000000000000', '?v=nonsense']) {
      const res = await raw('GET', `${C(trip)}${query}`, { sub: 'owner' });
      expect(res.headers.get('cache-control'), query).toBe('private, no-cache');
    }
    const again = await raw('GET', `${C(trip)}`, { sub: 'owner', headers: { 'If-None-Match': `"${data.cover_version}"` } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
  });

  it('401 without a token, 404 for a stranger (like a missing trip), 404 for a trip without an uploaded cover', async () => {
    const { trip } = await world();
    await upload(trip, 'owner');
    expect((await raw('GET', C(trip))).status).toBe(401);
    expect((await raw('GET', C(trip), { sub: 'stranger' })).status).toBe(404);
    expect((await raw('GET', C(99999), { sub: 'owner' })).status).toBe(404);
    const empty = await insertTrip((await row('SELECT user_id FROM trips WHERE id = $1', [trip]))[0].user_id);
    const res = await raw('GET', C(empty.id), { sub: 'owner' });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'no_cover' });
  });

  it('the list and the trip carry only the version, never the bytes', async () => {
    const { trip } = await world();
    const { data } = (await (await upload(trip, 'owner')).json()) as { data: { cover_version: string } };
    const list = await call('GET', '/api/trips', { sub: 'owner' });
    const rows = list.body.data as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({ id: trip, cover_version: data.cover_version, cover_image_url: null });
    expect(JSON.stringify(list.body).length).toBeLessThan(2000);
    const one = await call('GET', `/api/trips/${trip}`, { sub: 'editor' });
    expect(one.body.data).toMatchObject({ cover_version: data.cover_version });
  });
});

describe('DELETE /api/trips/:id/cover', () => {
  it('removes the picture and the version; only the owner may', async () => {
    const { trip } = await world();
    await upload(trip, 'owner');
    expect((await raw('DELETE', C(trip), { sub: 'editor' })).status).toBe(403);
    expect((await raw('DELETE', C(trip), { sub: 'stranger' })).status).toBe(404);
    expect((await raw('DELETE', C(trip))).status).toBe(401);
    expect((await raw('DELETE', C(trip), { sub: 'owner' })).status).toBe(200);
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
    expect((await row('SELECT cover_version FROM trips WHERE id = $1', [trip]))[0]).toEqual({ cover_version: null });
    expect((await raw('GET', C(trip), { sub: 'owner' })).status).toBe(404);
    // Removing a cover that is not there is fine.
    expect((await raw('DELETE', C(trip), { sub: 'owner' })).status).toBe(200);
  });

  it('deleting the trip deletes its picture', async () => {
    const { trip } = await world();
    await upload(trip, 'owner');
    expect((await call('DELETE', `/api/trips/${trip}`, { sub: 'owner' })).status).toBe(200);
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
  });
});

describe('a link and a picture are one cover', () => {
  it('choosing a link drops the uploaded picture; clearing the link leaves it', async () => {
    const { trip } = await world();
    await upload(trip, 'owner');
    expect((await call('PATCH', `/api/trips/${trip}`, { sub: 'owner', body: { cover_image_url: null } })).status).toBe(200);
    expect((await row('SELECT cover_version FROM trips WHERE id = $1', [trip]))[0].cover_version).toMatch(/^[0-9a-f]{16}$/);
    const res = await call('PATCH', `/api/trips/${trip}`, { sub: 'owner', body: { cover_image_url: 'https://upload.wikimedia.org/a.jpg' } });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ cover_image_url: 'https://upload.wikimedia.org/a.jpg', cover_version: null });
    expect(await row('SELECT 1 FROM trip_covers')).toEqual([]);
  });

  it('still refuses a link that is not http(s), exactly as before', async () => {
    const { trip } = await world();
    const res = await call('PATCH', `/api/trips/${trip}`, { sub: 'owner', body: { cover_image_url: 'javascript:alert(1)' } });
    expect(res.status).toBe(422);
  });
});

describe('GET /api/public/trips/:slug/cover', () => {
  it('serves a public trip without a token, 404 for a private one, and ends with the share', async () => {
    const { trip } = await world();
    const { data } = (await (await upload(trip, 'owner')).json()) as { data: { cover_version: string } };
    const [{ public_slug: slug }] = await row('SELECT public_slug FROM trips WHERE id = $1', [trip]);
    expect((await raw('GET', `/api/public/trips/${slug}/cover`)).status).toBe(404); // private
    await testPool().query('UPDATE trips SET is_public = true WHERE id = $1', [trip]);
    const res = await raw('GET', `/api/public/trips/${slug}/cover?v=${data.cover_version}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(WEBP);
    const pub = await call('GET', `/api/public/trips/${slug}`);
    expect(pub.body.data).toMatchObject({ cover_version: data.cover_version });
    expect((await raw('GET', '/api/public/trips/not-a-uuid/cover')).status).toBe(400);
    await call('POST', `/api/trips/${trip}/share/revoke`, { sub: 'owner' });
    expect((await raw('GET', `/api/public/trips/${slug}/cover`)).status).toBe(404);
  });
});
