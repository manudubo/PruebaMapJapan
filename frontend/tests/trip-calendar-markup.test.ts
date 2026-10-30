import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { buildCsp } from '../build/cspPlugin';

// EXPORT-02: the single ".ics" button became a panel that modules/calendarPanel.ts fills. A rename in
// the page must not silently leave the trip page without any way to add it to a calendar.
const html = readFileSync(resolve(__dirname, '../trip.html'), 'utf8');
const page = readFileSync(resolve(__dirname, '../src/pages/tripDetail.ts'), 'utf8');

describe('trip.html calendar panel', () => {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  it('has a hidden #calendar-panel among the trip actions, and no leftover single button', () => {
    const panel = doc.getElementById('calendar-panel');
    expect(panel).not.toBeNull();
    expect(panel!.hasAttribute('hidden')).toBe(true);
    expect(panel!.closest('.trip-actions')).not.toBeNull();
    expect(doc.getElementById('export-ics-btn')).toBeNull();
    expect(doc.getElementById('export-ics-help')).toBeNull();
  });

  it('tripDetail fills it, for the owner only through the calendar permission', () => {
    expect(page).toContain("byId<HTMLElement>('calendar-panel')");
    expect(page).toContain("accessOf(t).can('calendar')");
    expect(page).toContain("mode !== 'public'");
  });
});

describe('CSP: the Google button is a link, not a request', () => {
  const csp = buildCsp({ apiUrl: 'https://api.example.org/api', keycloakUrl: 'https://kc.example.org', target: 'build' });

  it('needs no new connect-src and no navigate-to', () => {
    expect(csp).not.toContain('calendar.google.com');
    expect(csp).not.toContain('navigate-to');
    expect(csp).toContain("connect-src 'self' https://api.example.org");
  });
});
