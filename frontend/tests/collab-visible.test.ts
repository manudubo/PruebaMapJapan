// WP-16, the small pieces: the build switch and its wiring, "Added by" on a place (trip page and editor), the access in words,
// the card's "More" button, the shared card's sentence with the switch on and off, and the editor's access note.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isCollabVisibleEnabled } from '@/modules/collabVisibleFlag';
import { apiActivityToActivity } from '@/modules/tripAdapter';
import { buildLegendItem, accessChipText } from '@/pages/tripDetail';
import { renderTripCard, renderTripGroups } from '@/pages/tripCards';
import { renderSharedTripCard } from '@/pages/sharedTrips';
import { accessNote } from '@/pages/trip-edit/ui/readOnly';
import { signal } from '@/pages/trip-edit/signals';
import { buildActivityRow, updateActivityRow } from '@/pages/trip-edit/views/activityRow';
import { setLocale } from '@/i18n/locale';
import type { ApiSharedTrip } from '@/api/client';
import type { ApiActivity, ApiTrip } from '@/types';
import type { Day } from '@/types';
import { vi } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';

const root = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');

afterEach(() => {
  vi.unstubAllEnvs();
  setLocale('en');
  document.body.innerHTML = '';
});

describe('the build switch VITE_FEATURE_COLLAB_VISIBLE', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['anything', true],
    ['false', false], ['FALSE', false], ['0', false], ['off', false], ['no', false], [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isCollabVisibleEnabled(flag)).toBe(expected);
  });

  it('is wired like the other switches: Dockerfile ARG and ENV, compose build arg, .env.example', () => {
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_COLLAB_VISIBLE=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_COLLAB_VISIBLE=${VITE_FEATURE_COLLAB_VISIBLE}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_COLLAB_VISIBLE: ${FEATURE_COLLAB_VISIBLE:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_COLLAB_VISIBLE=true$/m);
  });

  it('reads the build variable when no argument is given', () => {
    vi.stubEnv('VITE_FEATURE_COLLAB_VISIBLE', 'false');
    expect(isCollabVisibleEnabled()).toBe(false);
    vi.stubEnv('VITE_FEATURE_COLLAB_VISIBLE', '');
    expect(isCollabVisibleEnabled()).toBe(true);
  });
});

const activity = (over: Partial<ApiActivity> = {}): ApiActivity => ({
  id: '1', name: 'Senso-ji', lat: null, lng: null, notes: null, is_optional: false, is_generic: false, maps_url: null, order_index: 0, time: null, ...over,
});
const DAY: Day = { label: 'Day 1', color: '#ff3b30', activities: [] };

describe('"Added by" on the trip page', () => {
  it('the adapter carries the author as text data: a name for somebody else, `you` for the signed-in person, nothing without one', () => {
    expect(apiActivityToActivity(activity({ added_by_name: 'Ana', added_by_you: false })).addedBy).toEqual({ name: 'Ana', you: false });
    expect(apiActivityToActivity(activity({ added_by_name: 'Marta', added_by_you: true })).addedBy).toEqual({ name: 'Marta', you: true });
    expect(apiActivityToActivity(activity({ added_by_you: true })).addedBy).toEqual({ name: '', you: true });
    expect(apiActivityToActivity(activity()).addedBy).toBeUndefined();
  });

  it('a place of a shared trip says who added it, in words', () => {
    const item = buildLegendItem({ name: 'Senso-ji', notes: null, addedBy: { name: 'Ana', you: false } }, 0, DAY);
    expect(item.querySelector('.legend-added-by')?.textContent).toBe('Added by Ana');
    const mine = buildLegendItem({ name: 'Senso-ji', notes: null, addedBy: { name: 'Marta', you: true } }, 0, DAY);
    expect(mine.querySelector('.legend-added-by')?.textContent).toBe('Added by you');
  });

  it('says it in Spanish, with voseo', () => {
    setLocale('es');
    const item = buildLegendItem({ name: 'Senso-ji', notes: null, addedBy: { name: 'Ana', you: false } }, 0, DAY);
    expect(item.querySelector('.legend-added-by')?.textContent).toBe('Agregado por Ana');
    const mine = buildLegendItem({ name: 'Senso-ji', notes: null, addedBy: { name: 'Marta', you: true } }, 0, DAY);
    expect(mine.querySelector('.legend-added-by')?.textContent).toBe('Agregado por vos');
  });

  it('a single-person trip (no author) shows nothing: no noise', () => {
    const item = buildLegendItem({ name: 'Senso-ji', notes: null }, 0, DAY);
    expect(item.querySelector('.legend-added-by')).toBeNull();
  });

  it('puts the name in as text, never as markup', () => {
    const item = buildLegendItem({ name: 'x', notes: null, addedBy: { name: '<img src=x onerror=1>', you: false } }, 0, DAY);
    expect(item.querySelector('img')).toBeNull();
    expect(item.querySelector('.legend-added-by')?.textContent).toBe('Added by <img src=x onerror=1>');
  });

  it('with the switch off the trip page is what it was', () => {
    vi.stubEnv('VITE_FEATURE_COLLAB_VISIBLE', 'false');
    const item = buildLegendItem({ name: 'Senso-ji', notes: null, addedBy: { name: 'Ana', you: false } }, 0, DAY);
    expect(item.querySelector('.legend-added-by')).toBeNull();
  });
});

describe('the access in words (trip page chip)', () => {
  const t = (over: Partial<ApiTrip>): ApiTrip => ({
    id: '1', user_id: 'u', name: 'Japan', description: null, start_date: null, end_date: null, cover_image_url: null,
    is_public: false, public_slug: null, destinations: [], ...over,
  });
  it('Owner only when somebody else is on the trip; You can edit; View only; nothing for a private trip of one', () => {
    expect(accessChipText(t({ role: 'owner', shared_with_others: true }))).toBe('Owner');
    expect(accessChipText(t({ role: 'owner' }))).toBeNull();
    expect(accessChipText(t({}))).toBeNull();
    expect(accessChipText(t({ role: 'editor' }))).toBe('You can edit');
    expect(accessChipText(t({ role: 'viewer' }))).toBe('View only');
  });
  it('in Spanish', () => {
    setLocale('es');
    expect(accessChipText(t({ role: 'owner', shared_with_others: true }))).toBe('Propietario');
    expect(accessChipText(t({ role: 'editor' }))).toBe('Podés editar');
    expect(accessChipText(t({ role: 'viewer' }))).toBe('Solo lectura');
  });
});

describe('the editor: access note and "Added by" chip', () => {
  it('an Editor and the Owner of a shared trip get a note; a Viewer (already told "View only.") and a private trip of one do not', () => {
    expect(accessNote({ role: 'editor' })?.textContent).toContain('You can edit');
    expect(accessNote({ role: 'owner', shared_with_others: true })?.textContent).toMatch(/^Owner\./);
    expect(accessNote({ role: 'owner' })).toBeNull();
    expect(accessNote({})).toBeNull();
    expect(accessNote({ role: 'viewer' })).toBeNull();
    expect(accessNote({ role: 'editor' })?.getAttribute('role')).toBe('note');
  });

  function rowFor(act: Partial<ApiActivity>): HTMLElement {
    const a = { ...activity(act), _key: 'a1' };
    const store = { locate: () => ({ act: a }), rowSignal: () => signal(0) } as unknown as Parameters<typeof buildActivityRow>[0]['store'];
    const li = buildActivityRow({ store } as Parameters<typeof buildActivityRow>[0], 'a1');
    updateActivityRow(li, { act: a, index: 0, count: 1, moveTargets: [], label: '1', color: '#ff3b30' });
    return li;
  }

  it('the row shows who added the place as a tag with words', () => {
    const li = rowFor({ added_by_name: 'Ana', added_by_you: false });
    const by = li.querySelector<HTMLElement>('[data-role="by"]')!;
    expect(by.hidden).toBe(false);
    expect(by.textContent).toBe('Added by Ana');
    const mine = rowFor({ added_by_name: '', added_by_you: true });
    expect(mine.querySelector('[data-role="by"]')?.textContent).toBe('Added by you');
  });

  it('a place with no author (single-person trip) has no such tag, and neither has a build with the switch off', () => {
    expect(rowFor({}).querySelector<HTMLElement>('[data-role="by"]')!.hidden).toBe(true);
    vi.stubEnv('VITE_FEATURE_COLLAB_VISIBLE', 'false');
    const li = rowFor({ added_by_name: 'Ana', added_by_you: false });
    expect(li.querySelector<HTMLElement>('[data-role="by"]')!.hidden).toBe(true);
  });
});

const trip = (over: Partial<ApiTrip> = {}): ApiTrip => ({
  id: '5', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-01', end_date: '2027-03-08',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [], ...over,
});

describe('the dashboard card', () => {
  it('has Edit only (the card itself opens the trip) when nothing manages it', () => {
    const card = renderTripCard(trip());
    expect([...card.querySelectorAll('.trip-card-actions > *')].map((x) => x.textContent)).toEqual(['Edit']);
    expect(card.querySelector('.trip-card-more')).toBeNull();
  });

  it('gets one "More" button, named for its trip, that tells the caller which trip and which button', () => {
    const calls: Array<[ApiTrip, HTMLElement]> = [];
    const card = renderTripCard(trip({ name: 'Japan 2027' }), new Date(2027, 1, 10), { onManage: (tr, opener) => calls.push([tr, opener]) });
    // V4-02: one overflow button at the corner of the card; no row of words under it (Edit moved into the sheet).
    expect(card.querySelector('.trip-card-actions')).toBeNull();
    const more = card.querySelector<HTMLButtonElement>('.trip-card-more')!;
    expect(more.getAttribute('aria-label')).toBe('More actions for Japan 2027');
    expect(more.getAttribute('aria-haspopup')).toBe('dialog');
    expect(more.type).toBe('button');
    more.click();
    expect(calls).toHaveLength(1);
    expect(calls[0]![0].id).toBe('5');
    expect(calls[0]![1]).toBe(more);
  });

  it('Share, Duplicate and Delete are not repeated on the card: they live behind More only', () => {
    const card = renderTripCard(trip(), new Date(), { onManage: () => {} });
    const names = [...card.querySelectorAll('a, button')].map((x) => (x.textContent ?? '').trim());
    expect(names.filter((n) => /share|duplicate|delete/i.test(n))).toEqual([]);
  });

  it('the groups pass the option to every card', () => {
    const grid = document.createElement('div');
    renderTripGroups(grid, [trip({ id: '1' }), trip({ id: '2' })], new Date(2027, 1, 10), { onManage: () => {} });
    expect(grid.querySelectorAll('.trip-card-more')).toHaveLength(2);
  });

  it('says More in Spanish', () => {
    setLocale('es');
    const card = renderTripCard(trip({ name: 'Japón' }), new Date(), { onManage: () => {} });
    expect(card.querySelector('.trip-card-more')?.textContent).toBe('Más');
    expect(card.querySelector('.trip-card-more')?.getAttribute('aria-label')).toBe('Más acciones para Japón');
  });
});

describe('Shared with me: the sentence says what you can do', () => {
  const shared = (role: 'editor' | 'viewer'): ApiSharedTrip => ({ ...trip(), role, owner_name: 'Maria' } as ApiSharedTrip);
  it('You can edit / View only, and no More button on a card that is not yours', () => {
    const edit = renderSharedTripCard(shared('editor'), () => {});
    expect(edit.querySelector('.trip-card-shared')?.textContent).toBe('Shared by Maria. You can edit.');
    expect(edit.querySelector('.trip-card-more')).toBeNull();
    expect(renderSharedTripCard(shared('viewer'), () => {}).querySelector('.trip-card-shared')?.textContent).toBe('Shared by Maria. View only.');
  });
  it('a viewer opens the trip (Open), an editor edits it (Edit): the word matches what the person can do', () => {
    const action = (role: 'editor' | 'viewer') => renderSharedTripCard(shared(role), () => {}).querySelector('.trip-card-edit')!;
    expect(action('editor').textContent).toBe('Edit');
    expect(action('viewer').textContent).toBe('Open');
    expect(action('viewer').getAttribute('aria-label')).toMatch(/^Open /);
  });
  it('with the switch off it is the sentence it was', () => {
    vi.stubEnv('VITE_FEATURE_COLLAB_VISIBLE', 'false');
    expect(renderSharedTripCard(shared('viewer'), () => {}).querySelector('.trip-card-shared')?.textContent).toBe('Shared by Maria. Your role: Viewer.');
  });
  it('in Spanish', () => {
    setLocale('es');
    expect(renderSharedTripCard(shared('editor'), () => {}).querySelector('.trip-card-shared')?.textContent).toBe('Compartido por Maria. Podés editar.');
  });
});

describe('the editor store: a place the person adds on a shared trip is theirs', () => {
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: 1, days: [], activities: [] })) }) as unknown as EditorApi;
  function added(over: Partial<ApiTrip>): ApiActivity | null {
    vi.useFakeTimers();
    try {
      const store = new EditorStore(trip(over), api, new SaveQueue({ retryDelaysMs: [] }), { debounceMs: 100, undoMs: 1000 });
      const d = store.addDestination({ name: 'Kyoto', country: 'Japan', lat: 35, lng: 135 });
      return store.addActivity(d._key, '2027-03-02', { name: 'Temple' });
    } finally {
      vi.useRealTimers();
    }
  }
  it('says "Added by you" when somebody else is on the trip, or the person is an Editor', () => {
    expect(added({ shared_with_others: true })?.added_by_you).toBe(true);
    expect(added({ role: 'editor' })?.added_by_you).toBe(true);
  });
  it('says nothing on a private trip of one', () => {
    expect(added({})).not.toHaveProperty('added_by_you');
    expect(added({ role: 'owner' })).not.toHaveProperty('added_by_you');
  });
});
