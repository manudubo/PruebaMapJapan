// WP-10, the small pieces: the build switch and its wiring, the words for age and size, the offline map note, the
// banner above a copy.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isOfflineTripEnabled } from '@/modules/offlineTripFlag';
import { ageDays, sizeText, STALE_DAYS, whenText } from '@/modules/offlineTrip/age';
import { renderOfflineMapNote, removeOfflineMapNotes } from '@/modules/offlineTrip/mapNote';
import { copyBannerText } from '@/modules/offlineTrip/read';
import { setLocale } from '@/i18n/locale';

const root = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');

describe('the build switch VITE_FEATURE_OFFLINE_TRIP', () => {
  it.each([
    [undefined, true],
    ['', true],
    ['true', true],
    ['1', true],
    ['anything', true],
    ['false', false],
    ['FALSE', false],
    ['0', false],
    ['off', false],
    ['no', false],
    [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isOfflineTripEnabled(flag)).toBe(expected);
  });

  it('is wired like the Today switch: Dockerfile ARG and ENV, compose build arg, .env.example', () => {
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_OFFLINE_TRIP=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_OFFLINE_TRIP=${VITE_FEATURE_OFFLINE_TRIP}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_OFFLINE_TRIP: ${FEATURE_OFFLINE_TRIP:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_OFFLINE_TRIP=true$/m);
  });
});

describe('age and size in words', () => {
  const at = (y: number, m: number, d: number, h: number, min: number): number => new Date(y, m, d, h, min).getTime();
  const NOW = at(2026, 10, 19, 22, 0);

  afterEach(() => setLocale('en'));

  it('counts calendar days, never negative', () => {
    expect(ageDays(at(2026, 10, 19, 1, 0), NOW)).toBe(0);
    expect(ageDays(at(2026, 10, 18, 23, 59), NOW)).toBe(1);
    expect(ageDays(at(2026, 10, 9, 8, 0), NOW)).toBe(10);
    expect(ageDays(at(2026, 10, 20, 8, 0), NOW)).toBe(0); // a phone clock that went back
    expect(STALE_DAYS).toBe(7);
  });

  it('says today, yesterday, or the date, always with the time', () => {
    expect(whenText(at(2026, 10, 19, 21, 40), NOW, 'en')).toBe('today at 9:40 PM');
    expect(whenText(at(2026, 10, 18, 21, 40), NOW, 'en')).toBe('yesterday at 9:40 PM');
    expect(whenText(at(2026, 10, 16, 21, 40), NOW, 'en')).toBe('Nov 16 at 9:40 PM');
  });

  it('says it in Spanish too (the catalog pair)', () => {
    setLocale('es');
    expect(whenText(at(2026, 10, 19, 21, 40), NOW, 'es')).toBe('hoy a las 21:40');
    expect(whenText(at(2026, 10, 18, 21, 40), NOW, 'es')).toBe('ayer a las 21:40');
  });

  it('sizes: at least 1 KB, KB up to a megabyte, then MB', () => {
    expect(sizeText(10, 'en')).toBe('1 KB');
    expect(sizeText(860_160, 'en')).toBe('840 KB');
    expect(sizeText(1_258_291, 'en')).toBe('1.2 MB');
  });

  it('the one-line status above a copy names where it is from and why it is shown', () => {
    // Pinned at midday: with the real clock, a run just after midnight put "a minute ago" on yesterday.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    const savedAt = Date.now() - 60_000;
    try {
    expect(copyBannerText(savedAt, 'offline')).toMatch(/^Saved copy from today at .+ - offline$/);
    expect(copyBannerText(savedAt, 'slow')).toMatch(/^Saved copy from today at .+ - the server is slow, updating when it answers$/);
    } finally { vi.useRealTimers(); }
  });
});

describe('the offline map note', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  const slot = (): HTMLElement => {
    document.body.innerHTML = '<div id="wrap"><div class="map-container" id="slot"></div></div>';
    return document.getElementById('slot')!;
  };
  const places = [
    { name: 'Kyoto', label: 'Kyoto', country: 'Japan', lat: 35.01, lng: 135.77 },
    { name: 'Tokyo', label: 'Tokyo (return)', country: 'Japan', lat: 35.68, lng: 139.69 },
  ];

  it('overview: says the map is not available, lists each city with an Open in Maps link', () => {
    const s = slot();
    const note = renderOfflineMapNote(s, 'overview', places, false);
    expect(s.previousElementSibling).toBe(note);
    expect(note.querySelector('h3')?.textContent).toBe('Map not available offline');
    const rows = [...note.querySelectorAll('.offline-map-place')];
    expect(rows.map((r) => r.querySelector('.offline-map-place-name')?.textContent)).toEqual(['Kyoto', 'Tokyo (return)']);
    const links = [...note.querySelectorAll<HTMLAnchorElement>('a')];
    expect(links).toHaveLength(2);
    expect(links[0]!.textContent).toBe('Open in Maps');
    expect(links[0]!.getAttribute('aria-label')).toBe('Open in Maps: Kyoto'); // the visible words come first
    expect(links[0]!.href).toBe('https://www.google.com/maps/search/?api=1&query=Kyoto%2C%20Japan');
    expect(links[0]!.target).toBe('_blank');
    expect(links[0]!.rel).toBe('noopener');
    expect(note.textContent).not.toContain('Apple');
  });

  it('on iPhone and iPad it adds Open in Apple Maps for each place', () => {
    const note = renderOfflineMapNote(slot(), 'overview', places, true);
    const apple = [...note.querySelectorAll<HTMLAnchorElement>('a')].filter((a) => a.textContent === 'Open in Apple Maps');
    expect(apple).toHaveLength(2);
    expect(apple[0]!.href.startsWith('https://maps.apple.com/')).toBe(true);
    expect(apple[1]!.getAttribute('aria-label')).toBe('Open in Apple Maps: Tokyo (return)');
  });

  it('city: one set of buttons for the city, and a pointer to the places listed below', () => {
    const note = renderOfflineMapNote(slot(), 'city', [places[0]!], false);
    expect(note.querySelector('.offline-map-places')).toBeNull();
    expect(note.querySelectorAll('a')).toHaveLength(1);
    expect(note.textContent).toContain('The places are listed below');
  });

  it('replaces a note that is already there and can be removed', () => {
    const s = slot();
    renderOfflineMapNote(s, 'overview', places, false);
    renderOfflineMapNote(s, 'overview', places, false);
    expect(document.querySelectorAll('.offline-map-note')).toHaveLength(1);
    removeOfflineMapNotes();
    expect(document.querySelectorAll('.offline-map-note')).toHaveLength(0);
  });

  it('says it in Spanish', () => {
    setLocale('es');
    const note = renderOfflineMapNote(slot(), 'city', [places[0]!], false);
    expect(note.querySelector('h3')?.textContent).toBe('Mapa no disponible sin conexión');
    expect(note.querySelector('a')?.textContent).toBe('Abrir en Maps');
    setLocale('en');
  });
});
