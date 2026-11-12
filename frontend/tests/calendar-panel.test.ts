import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { mountCalendarPanel, type CalendarPanelOptions } from '@/modules/calendarPanel';
import type { CalendarApi, CalendarLinkState } from '@/api/calendarApi';
import { CALENDAR_TEXT as T, googleSubscribeUrl, webcalUrl } from '@/modules/calendarLink';

// EXPORT-02: the panel with a fake API. No network, no clipboard, no file system.

const FEED_PATH = '/api/calendar/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics';
const NEW_PATH = '/api/calendar/BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB.ics';
const feedUrl = (p: string) => `https://trips.example.org${p}`;

function fakeApi(initial: CalendarLinkState = { enabled: false }) {
  let state = initial;
  const calls: string[] = [];
  const api: CalendarApi = {
    get: vi.fn(async () => { calls.push('get'); return state; }),
    enable: vi.fn(async () => { calls.push('enable'); state = { enabled: true, path: FEED_PATH }; return state; }),
    reset: vi.fn(async () => { calls.push('reset'); state = { enabled: true, path: NEW_PATH }; return state; }),
    disable: vi.fn(async () => { calls.push('disable'); state = { enabled: false }; return state; }),
  };
  return { api, calls };
}

let host: HTMLElement;
let announce: Mock<(message: string) => void>;
let download: Mock<() => void>;
let copy: Mock<(text: string) => Promise<void>>;

beforeEach(() => {
  document.body.innerHTML = '<div id="calendar-panel" hidden></div>';
  host = document.getElementById('calendar-panel')!;
  announce = vi.fn();
  download = vi.fn();
  copy = vi.fn(async () => undefined);
});

function mount(api: CalendarApi, over: Partial<CalendarPanelOptions> = {}) {
  return mountCalendarPanel({ host, tripId: '7', isOwner: true, hasEvents: true, api, feedUrl, download, announce, copy, ...over });
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => host.querySelector<T>(sel)!;
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const click = async (sel: string): Promise<void> => { $(sel).click(); await flush(); };

describe('owner: closed by default, asks the server only when opened', () => {
  it('shows one labelled toggle, collapsed, and makes no request', () => {
    const { api, calls } = fakeApi();
    mount(api);
    expect(host.hidden).toBe(false);
    const toggle = $('#calendar-toggle');
    expect(toggle.textContent).toBe('Add to calendar');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('calendar-body');
    expect($('#calendar-body').hidden).toBe(true);
    expect(calls).toEqual([]);
  });

  it('opening reads the state once; closing and reopening does not ask again', async () => {
    const { api, calls } = fakeApi();
    mount(api);
    await click('#calendar-toggle');
    expect(calls).toEqual(['get']);
    expect($('#calendar-toggle').getAttribute('aria-expanded')).toBe('true');
    await click('#calendar-toggle');
    expect($('#calendar-body').hidden).toBe(true);
    expect(document.activeElement?.id).toBe('calendar-toggle');
    await click('#calendar-toggle');
    expect(calls).toEqual(['get']);
  });

  it('a failed read says so in words, as an alert, and offers Try again', async () => {
    const { api } = fakeApi();
    (api.get as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('offline'));
    mount(api);
    await click('#calendar-toggle');
    expect($('#calendar-error').getAttribute('role')).toBe('alert');
    expect($('#calendar-error').textContent).toContain(T.loadFailed);
    await click('#calendar-retry');
    expect($('#calendar-state').textContent).toBe(T.stateOff);
  });
});

describe('owner: link off', () => {
  it('says nothing is shared, explains what the link is, and offers one primary action', async () => {
    const { api } = fakeApi();
    mount(api);
    await click('#calendar-toggle');
    expect($('#calendar-state').textContent).toBe(T.stateOff);
    expect($('#calendar-intro').textContent).toBe(T.intro);
    expect($('#calendar-contents').textContent).toContain('never included');
    expect($('#calendar-privacy').textContent).toContain('Anyone who has this link can see the whole plan');
    expect(host.querySelector('#calendar-google')).toBeNull();
    expect($('#calendar-enable').textContent).toBe(T.enable);
  });

  it('Create calendar link turns it on, shows the three doors, announces it and moves focus to the first', async () => {
    const { api, calls } = fakeApi();
    mount(api);
    await click('#calendar-toggle');
    await click('#calendar-enable');
    expect(calls).toEqual(['get', 'enable']);
    expect(announce).toHaveBeenCalledWith(T.enabledDone);
    expect($('#calendar-state').textContent).toBe(T.stateOn);
    expect(document.activeElement?.id).toBe('calendar-google');

    const google = $<HTMLAnchorElement>('#calendar-google');
    expect(google.textContent).toBe('Google Calendar');
    expect(google.getAttribute('href')).toBe(googleSubscribeUrl(feedUrl(FEED_PATH)));
    expect(google.getAttribute('target')).toBe('_blank');
    expect(google.getAttribute('rel')).toBe('noopener noreferrer');
    const apple = $<HTMLAnchorElement>('#calendar-webcal');
    expect(apple.textContent).toBe('Apple Calendar / Outlook');
    expect(apple.getAttribute('href')).toBe(webcalUrl(feedUrl(FEED_PATH)));
    expect($('#calendar-copy').textContent).toBe('Copy link');
    expect($('#calendar-reset').textContent).toBe('Reset link');
    expect($('#calendar-off').textContent).toBe('Turn off');
    expect($<HTMLInputElement>('#calendar-url').value).toBe(feedUrl(FEED_PATH));
    expect($<HTMLInputElement>('#calendar-url').readOnly).toBe(true);
  });

  it('with no dated items the link cannot be created, and the reason is written out', async () => {
    const { api } = fakeApi();
    mount(api, { hasEvents: false });
    await click('#calendar-toggle');
    expect($<HTMLButtonElement>('#calendar-enable').disabled).toBe(true);
    expect($('#calendar-empty').textContent).toContain('no dated activities');
    expect(host.querySelector('#calendar-download')).toBeNull();
  });
});

describe('owner: link on', () => {
  async function open(initial: CalendarLinkState = { enabled: true, path: FEED_PATH }, over: Partial<CalendarPanelOptions> = {}) {
    const fake = fakeApi(initial);
    mount(fake.api, over);
    await click('#calendar-toggle');
    return fake;
  }

  it('shows the refresh and privacy notes in words', async () => {
    await open();
    expect($('#calendar-refresh').textContent).toBe(T.refresh);
    expect($('#calendar-privacy').textContent).toBe(T.privacy);
    expect(host.querySelector('#calendar-private-host')).toBeNull();
  });

  it('warns, in a sentence starting "Note:", when the address is only reachable on a private network', async () => {
    await open({ enabled: true, path: FEED_PATH }, { feedUrl: (p) => `http://192.168.1.5:8787${p}` });
    expect($('#calendar-private-host').textContent).toMatch(/^Note: This site is reachable only from a private network/);
  });

  it('Copy link copies the https address and says so; a refused clipboard selects the box instead', async () => {
    await open();
    await click('#calendar-copy');
    expect(copy).toHaveBeenCalledWith(feedUrl(FEED_PATH));
    expect(announce).toHaveBeenCalledWith(T.copied);

    copy.mockRejectedValueOnce(new Error('denied'));
    await click('#calendar-copy');
    expect(announce).toHaveBeenCalledWith(T.copyFailed);
    expect($('#calendar-message').textContent).toBe(T.copyFailed);
  });

  it('Reset link asks first (focus on Cancel); Cancel changes nothing and returns focus', async () => {
    const { api, calls } = await open();
    await click('#calendar-reset');
    expect($('#calendar-confirm').getAttribute('role')).toBe('group');
    expect($('#calendar-confirm-text').textContent).toBe(T.confirmReset);
    expect(document.activeElement?.id).toBe('calendar-confirm-cancel');
    await click('#calendar-confirm-cancel');
    expect(calls).toEqual(['get']);
    expect(host.querySelector('#calendar-confirm')).toBeNull();
    expect(document.activeElement?.id).toBe('calendar-reset');
    expect(api.reset).not.toHaveBeenCalled();
  });

  it('confirming a reset swaps in the new link and says the old one no longer works', async () => {
    const { calls } = await open();
    await click('#calendar-reset');
    await click('#calendar-confirm-yes');
    expect(calls).toEqual(['get', 'reset']);
    expect($<HTMLInputElement>('#calendar-url').value).toBe(feedUrl(NEW_PATH));
    expect($<HTMLAnchorElement>('#calendar-webcal').getAttribute('href')).toBe(webcalUrl(feedUrl(NEW_PATH)));
    expect(announce).toHaveBeenCalledWith(T.resetDone);
    expect($('#calendar-message').textContent).toBe(T.resetDone);
  });

  it('Turn off asks first; confirming returns to the off state with focus on Create calendar link', async () => {
    const { calls } = await open();
    await click('#calendar-off');
    expect($('#calendar-confirm-text').textContent).toBe(T.confirmOff);
    await click('#calendar-confirm-yes');
    expect(calls).toEqual(['get', 'disable']);
    expect($('#calendar-state').textContent).toBe(T.stateOff);
    expect(host.querySelector('#calendar-url')).toBeNull();
    expect(document.activeElement?.id).toBe('calendar-enable');
    expect(announce).toHaveBeenCalledWith(T.offDone);
  });

  it('a failed change keeps the link, explains the failure and re-enables the controls', async () => {
    const { api } = await open();
    (api.reset as ReturnType<typeof vi.fn>).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 429 }));
    await click('#calendar-reset');
    await click('#calendar-confirm-yes');
    expect($<HTMLInputElement>('#calendar-url').value).toBe(feedUrl(FEED_PATH));
    expect($('#calendar-message').textContent).toContain('Too many changes');
    expect($<HTMLButtonElement>('#calendar-reset').disabled).toBe(false);
  });

  it('never renders the link as markup: only as an href, a value and text', async () => {
    await open({ enabled: true, path: '/api/calendar/<img src=x onerror=alert(1)>.ics' });
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelectorAll('script').length).toBe(0);
  });
});

describe('download file', () => {
  it('is a secondary text link inside the owner panel, and saves the file', async () => {
    const { api } = fakeApi();
    mount(api);
    await click('#calendar-toggle');
    const link = $('#calendar-download');
    expect(link.tagName).toBe('BUTTON');
    expect(link.classList.contains('btn-link')).toBe(true);
    expect(link.textContent).toBe('Download file');
    expect($('#calendar-download-help').textContent).toContain('does not update by itself');
    await click('#calendar-download');
    expect(download).toHaveBeenCalledOnce();
    expect(announce).toHaveBeenCalledWith(T.downloaded);
  });
});

describe('not the owner (a collaborator or a visitor of a public link)', () => {
  it('gets only the one-time file: no subscription controls, no request', async () => {
    const { api, calls } = fakeApi();
    mount(api, { isOwner: false });
    expect(host.hidden).toBe(false);
    expect(host.querySelector('#calendar-toggle')).toBeNull();
    expect(host.querySelector('#calendar-enable')).toBeNull();
    expect($('#calendar-download').textContent).toBe('Add to calendar: download file');
    await click('#calendar-download');
    expect(download).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  it('with nothing dated the panel stays hidden', () => {
    const { api } = fakeApi();
    mount(api, { isOwner: false, hasEvents: false });
    expect(host.hidden).toBe(true);
  });
});
