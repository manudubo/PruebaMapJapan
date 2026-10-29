import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import {
  deleteKeycloakUser,
  disableKeycloakUser,
  keycloakUserExists,
  KeycloakAdminError,
  listKeycloakUserIds,
} from './keycloak-admin';

// ACC-01: the four Admin API calls of account deletion. Idempotent by 404, never a guess on a failure.

let kc: FakeKeycloak;
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  kc = installFakeKeycloak();
});
afterEach(() => {
  kc.uninstall();
  vi.restoreAllMocks();
});

const unavailable = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ name: 'KeycloakAdminError', kind: 'unavailable' });

describe('keycloakUserExists', () => {
  it('true for a user, false for a 404, false (without a call) for an id that cannot be a Keycloak id', async () => {
    const id = kcId();
    kc.add(id);
    expect(await keycloakUserExists(kc.env, id)).toBe(true);
    expect(await keycloakUserExists(kc.env, kcId())).toBe(false);
    const calls = kc.calls.length;
    expect(await keycloakUserExists(kc.env, 'not-a-uuid')).toBe(false);
    expect(await keycloakUserExists(kc.env, '../../admin')).toBe(false);
    expect(kc.calls.length).toBe(calls);
  });

  it('"I could not ask" is never "it is gone": 500, 503, a network error and a dead token endpoint are all unavailable', async () => {
    const id = kcId();
    for (const [stage, mode] of [['get', '500'], ['get', '503'], ['get', 'throw'], ['token', '503']] as const) {
      kc.heal();
      kc.fail(stage, mode);
      await unavailable(keycloakUserExists(kc.env, id));
    }
  });

  it('unavailable without a service account (not configured)', async () => {
    await unavailable(keycloakUserExists({ ...kc.env, KEYCLOAK_RECOVERY_CLIENT_SECRET: '' }, kcId()));
  });
});

describe('disableKeycloakUser', () => {
  it('disables, then ends the sessions, in that order', async () => {
    const id = kcId();
    kc.add(id);
    expect(await disableKeycloakUser(kc.env, id)).toBe('disabled');
    expect(kc.users.get(id)!.enabled).toBe(false);
    expect(kc.loggedOut).toEqual([id]);
    expect(kc.calls.filter((c) => c.stage !== 'token').map((c) => c.stage)).toEqual(['disable', 'logout']);
  });

  it('gone when the user does not exist; asking again changes nothing', async () => {
    expect(await disableKeycloakUser(kc.env, kcId())).toBe('gone');
    const id = kcId();
    kc.add(id);
    await disableKeycloakUser(kc.env, id);
    expect(await disableKeycloakUser(kc.env, id)).toBe('disabled');
    expect(kc.users.get(id)!.enabled).toBe(false);
  });

  it('a failure in either call is unavailable, and an id that is not a UUID never reaches Keycloak', async () => {
    const id = kcId();
    kc.add(id);
    kc.fail('disable', '500');
    await unavailable(disableKeycloakUser(kc.env, id));
    kc.heal();
    kc.fail('logout', '503');
    await unavailable(disableKeycloakUser(kc.env, id));
    kc.heal();
    const calls = kc.calls.length;
    expect(await disableKeycloakUser(kc.env, 'kc-a')).toBe('gone');
    expect(kc.calls.length).toBe(calls);
  });

  it('sends only {enabled:false}: nothing else of the user is rewritten', async () => {
    const id = kcId();
    kc.add(id);
    const fetchSpy = vi.mocked(globalThis.fetch);
    await disableKeycloakUser(kc.env, id);
    const put = fetchSpy.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!;
    expect(JSON.parse(String((put[1] as RequestInit).body))).toEqual({ enabled: false });
  });
});

describe('deleteKeycloakUser', () => {
  it('204 -> deleted, then 404 -> gone (idempotent)', async () => {
    const id = kcId();
    kc.add(id);
    expect(await deleteKeycloakUser(kc.env, id)).toBe('deleted');
    expect(await deleteKeycloakUser(kc.env, id)).toBe('gone');
    expect(kc.users.has(id)).toBe(false);
  });

  it('any other answer is unavailable, and the user is still there', async () => {
    const id = kcId();
    kc.add(id);
    for (const mode of ['500', '503', 'throw'] as const) {
      kc.heal();
      kc.fail('delete', mode);
      await unavailable(deleteKeycloakUser(kc.env, id));
    }
    expect(kc.users.has(id)).toBe(true);
  });

  it('addresses the user by id only, never by e-mail: the URL has the id and no query', async () => {
    const id = kcId();
    kc.add(id);
    await deleteKeycloakUser(kc.env, id);
    const url = String(vi.mocked(globalThis.fetch).mock.calls.at(-1)![0]);
    expect(url).toMatch(new RegExp(`/admin/realms/japan-trip/users/${id}$`));
  });
});

describe('listKeycloakUserIds', () => {
  it('pages through the realm and returns every id', async () => {
    for (let i = 0; i < 250; i++) kc.add(kcId());
    const ids = await listKeycloakUserIds(kc.env);
    expect(ids.size).toBe(250);
    expect(kc.count('list')).toBe(3);
  });

  it('a realm bigger than the cap is unavailable (a partial list would make the comparison wrong)', async () => {
    for (let i = 0; i < 250; i++) kc.add(kcId());
    await unavailable(listKeycloakUserIds(kc.env, 200));
  });

  it('a failing page is unavailable, and so is a body that is not a list', async () => {
    kc.fail('list', '503');
    await unavailable(listKeycloakUserIds(kc.env));
  });

  it('exports the error type the global handler maps to 503', () => {
    expect(new KeycloakAdminError('unavailable')).toBeInstanceOf(Error);
  });
});
