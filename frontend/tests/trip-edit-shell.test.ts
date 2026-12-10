// Editor first paint (new-user walkthrough, finding 2): name, dates and a static route skeleton before the trip exists.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { paintEditorShell, removeEditorShell, hideEditorShell } from '@/pages/trip-edit/shell';
import { runPendingCreate } from '@/pages/trip-edit/pendingCreate';
import type { ApiTrip } from '@/types';

const trip = { name: 'Lisbon spring', start_date: '2027-04-10', end_date: '2027-04-17' };

beforeEach(() => {
  document.body.innerHTML = '<main id="main-content"><h1 id="trip-name-heading">Loading trip…</h1><div id="te-workspace" hidden><div id="te-view"></div></div></main>';
});

describe('editor shell', () => {
  it('shows the typed name and dates and a static skeleton at once', () => {
    paintEditorShell(trip);
    expect(document.getElementById('trip-name-heading')!.textContent).toBe('Lisbon spring');
    expect(document.getElementById('te-workspace')!.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('.te-shell-dates')!.textContent).toContain('Apr 2027');
    expect(document.querySelectorAll('.te-shell-row.skeleton')).toHaveLength(3);
    expect(document.querySelector('.te-shell-rows')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('is idempotent and goes away when the editor mounts', () => {
    paintEditorShell(null);
    paintEditorShell(trip);
    expect(document.querySelectorAll('#te-shell')).toHaveLength(1);
    removeEditorShell();
    expect(document.getElementById('te-shell')).toBeNull();
    expect(document.getElementById('te-workspace')!.hasAttribute('data-shell')).toBe(false);
  });

  it('while creating, the status is one line inside the skeleton (no second heading); a failure swaps in the card', async () => {
    const shell = paintEditorShell(trip)!;
    let fail!: (e: unknown) => void;
    const create = vi.fn(() => new Promise<ApiTrip>((_, rej) => { fail = rej; }));
    runPendingCreate(document.getElementById('main-content')!, { ...trip, description: null }, {
      create, onCreated: vi.fn(), onBack: vi.fn(), statusHost: shell.statusHost, onFailed: hideEditorShell,
    });
    const line = document.getElementById('te-creating')!;
    expect(shell.statusHost.contains(line)).toBe(true);
    expect(line.querySelector('h1')).toBeNull();
    expect(line.querySelector('[role="status"]')!.textContent).toBe('Creating your trip');
    fail(new TypeError('Failed to fetch'));
    await vi.waitFor(() => expect(document.getElementById('te-creating-error')).not.toBeNull());
    expect(document.getElementById('te-workspace')!.hasAttribute('hidden')).toBe(true);
    expect(document.getElementById('te-creating')!.textContent).toContain('Lisbon spring');
  });
});
