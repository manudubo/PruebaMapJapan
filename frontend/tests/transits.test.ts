import { describe, it, expect } from 'vitest';
import {
  TRANSIT_LIMITS,
  describeTransitName,
  describeTransitTimes,
  mapTransitIssues,
  sortTransits,
  toLocalInput,
  transitLegViews,
  transitModeLabel,
  validateTransitFields,
  type TransitDraft,
} from '@/modules/transits';
import { buildTransitItem, renderTransitList } from '@/modules/transitView';
import type { ApiTransit } from '@/types';

const draft = (over: Partial<TransitDraft> = {}): TransitDraft => ({
  mode: 'train', carrier: '', number: '', from_place: '', to_place: '',
  depart_at: '', arrive_at: '', reference_code: '', notes: '', ...over,
});

const leg = (over: Partial<ApiTransit> = {}): ApiTransit => ({
  id: '1', trip_id: '1', from_destination_id: '10', to_destination_id: '11', mode: 'train',
  carrier: null, number: null, from_place: null, to_place: null, depart_at: null, arrive_at: null,
  notes: null, order_index: 0, ...over,
});

const stops = [{ id: 10, city_name: 'Tokyo' }, { id: 11, city_name: 'Kyoto' }, { id: 12, city_name: 'Osaka' }];

describe('toLocalInput', () => {
  it.each([
    ['2026-03-01T09:30', '2026-03-01T09:30'],
    ['2026-03-01 09:30:00', '2026-03-01T09:30'],
    ['2026-03-01T09:30:45', '2026-03-01T09:30'],
    [' 2026-03-01T23:59 ', '2026-03-01T23:59'],
  ])('reads %s', (input, out) => expect(toLocalInput(input)).toBe(out));

  it.each([
    null, undefined, '', '2026-03-01', '2026-02-30T09:00', '0000-03-01T09:00', '2026-03-01T24:00',
    '2026-03-01T09:30Z', '2026-03-01T09:30:00+09:00', 'tomorrow',
  ])('rejects %s', (input) => expect(toLocalInput(input)).toBe(''));
});

describe('validateTransitFields', () => {
  it('accepts a leg with nothing but a mode', () => {
    expect(validateTransitFields(draft())).toEqual({ errors: {}, warnings: {} });
  });

  it('needs a known mode', () => {
    expect(validateTransitFields(draft({ mode: 'rocket' })).errors.mode).toBeTruthy();
  });

  it('flags arrival before departure on the arrival field, accepts equal and later', () => {
    const base = { depart_at: '2026-03-01T10:00' };
    expect(validateTransitFields(draft({ ...base, arrive_at: '2026-03-01T09:59' })).errors.arrive_at).toBe('Arrival cannot be before departure.');
    expect(validateTransitFields(draft({ ...base, arrive_at: '2026-03-01T10:00' })).errors).toEqual({});
    expect(validateTransitFields(draft({ ...base, arrive_at: '2026-03-02T06:10' })).errors).toEqual({});
  });

  it('does not compare when only one time is set', () => {
    expect(validateTransitFields(draft({ depart_at: '2026-03-01T10:00' })).errors).toEqual({});
    expect(validateTransitFields(draft({ arrive_at: '2026-03-01T10:00' })).errors).toEqual({});
  });

  it('flags a time that is not a real local date and time', () => {
    const { errors } = validateTransitFields(draft({ depart_at: '2026-02-30T10:00', arrive_at: '10:00' }));
    expect(errors.depart_at).toBeTruthy();
    expect(errors.arrive_at).toBeTruthy();
  });

  it.each([
    ['carrier', TRANSIT_LIMITS.carrier],
    ['number', TRANSIT_LIMITS.number],
    ['from_place', TRANSIT_LIMITS.place],
    ['to_place', TRANSIT_LIMITS.place],
    ['reference_code', TRANSIT_LIMITS.reference],
    ['notes', TRANSIT_LIMITS.notes],
  ] as const)('%s: the limit is accepted, one more is not', (name, max) => {
    expect(validateTransitFields(draft({ [name]: 'x'.repeat(max) })).errors[name]).toBeUndefined();
    expect(validateTransitFields(draft({ [name]: 'x'.repeat(max + 1) })).errors[name]).toBe(`Keep it under ${max} characters.`);
  });

  it('warns, without blocking, about times outside the trip dates', () => {
    const trip = { start_date: '2026-02-22', end_date: '2026-03-01' };
    const early = validateTransitFields(draft({ depart_at: '2026-02-21T22:00' }), trip);
    expect(early.errors).toEqual({});
    expect(early.warnings.depart_at).toBe('This is outside the trip dates.');
    expect(validateTransitFields(draft({ arrive_at: '2026-03-02T01:00' }), trip).warnings.arrive_at).toBeTruthy();
    expect(validateTransitFields(draft({ depart_at: '2026-03-01T23:00' }), trip).warnings).toEqual({});
    expect(validateTransitFields(draft({ depart_at: '2030-01-01T00:00' }), { start_date: null, end_date: null }).warnings).toEqual({});
  });
});

describe('mapTransitIssues', () => {
  it('maps API issues onto fields without echoing values', () => {
    expect(mapTransitIssues([
      { path: 'arrive_at', message: 'arrive_at must be on or after depart_at' },
      { path: 'reference_code', message: 'String must contain at most 64 character(s)' },
      { path: 'depart_at.date', message: 'x' },
      { path: 'unknown', message: 'x' },
    ])).toEqual({
      arrive_at: 'Arrival cannot be before departure.',
      reference_code: 'Check the booking reference.',
      depart_at: 'Enter a valid departure date and time.',
    });
    expect(mapTransitIssues(undefined)).toEqual({});
  });
});

describe('descriptions', () => {
  it('names the leg by mode, carrier and number', () => {
    expect(describeTransitName({ mode: 'train', carrier: null, number: null })).toBe('Train');
    expect(describeTransitName({ mode: 'train', carrier: null, number: 'Hikari 503' })).toBe('Train Hikari 503');
    expect(describeTransitName({ mode: 'flight', carrier: 'JAL', number: 'JL 082' })).toBe('Flight JAL JL 082');
    expect(transitModeLabel('weird')).toBe('Transport');
  });

  it('describes times as wall-clock readings, same day and overnight', () => {
    expect(describeTransitTimes({ depart_at: '2026-03-01 09:30:00', arrive_at: '2026-03-01 11:45:00' })).toBe('Sun 1 Mar, 09:30 to 11:45');
    expect(describeTransitTimes({ depart_at: '2026-03-01T22:00', arrive_at: '2026-03-02T06:10' })).toBe('Sun 1 Mar, 22:00 to Mon 2 Mar, 06:10');
    expect(describeTransitTimes({ depart_at: '2026-03-01T09:30', arrive_at: null })).toBe('Sun 1 Mar, 09:30');
    expect(describeTransitTimes({ depart_at: null, arrive_at: '2026-03-01T09:30' })).toBe('Arrives Sun 1 Mar, 09:30');
    expect(describeTransitTimes({ depart_at: null, arrive_at: null })).toBe('');
  });
});

describe('sortTransits and transitLegViews', () => {
  it('orders by order_index then id, as a copy', () => {
    const input = [leg({ id: '9', order_index: 1 }), leg({ id: '3', order_index: 0 }), leg({ id: '2', order_index: 1 })];
    expect(sortTransits(input).map((t) => t.id)).toEqual(['3', '2', '9']);
    expect(input.map((t) => t.id)).toEqual(['9', '3', '2']);
  });

  it('builds views in route order and skips legs whose stop is not listed', () => {
    const views = transitLegViews(
      [
        leg({ id: '2', from_destination_id: '11', to_destination_id: '12', mode: 'bus', from_place: 'Kyoto Station', to_place: 'Osaka Station' }),
        leg({ id: '1', carrier: 'JR Central', number: 'Hikari 503', depart_at: '2026-03-01 09:30:00', arrive_at: '2026-03-01 11:45:00', reference_code: 'ABC123', notes: 'Seat 7A' }),
        leg({ id: '3', from_destination_id: '10', to_destination_id: '99' }),
      ],
      stops,
    );
    expect(views.map((v) => v.id)).toEqual(['1', '2']);
    expect(views[0]).toMatchObject({
      name: 'Train JR Central Hikari 503', route: 'Tokyo to Kyoto', when: 'Sun 1 Mar, 09:30 to 11:45',
      reference: 'ABC123', notes: 'Seat 7A', fromIndex: 0, toIndex: 1,
    });
    expect(views[1]).toMatchObject({ mode: 'bus', places: 'Kyoto Station to Osaka Station', reference: '' });
  });

  it('reads a public payload (no reference_code) and an unknown mode', () => {
    const [v] = transitLegViews([leg({ mode: 'hyperloop' as ApiTransit['mode'] })], stops);
    expect(v).toMatchObject({ mode: 'other', reference: '' });
    expect(transitLegViews(undefined, stops)).toEqual([]);
  });
});

describe('transit viewer DOM', () => {
  const view = transitLegViews(
    [leg({ carrier: '<img src=x onerror=alert(1)>', notes: '<b>bold</b>', reference_code: 'ZXC987', depart_at: '2026-03-01T09:30' })],
    stops,
  )[0]!;

  it('renders everything as text, never markup', () => {
    const li = buildTransitItem(view);
    expect(li.querySelector('img, b')).toBeNull();
    expect(li.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(li.querySelector('.transit-notes')!.textContent).toBe('<b>bold</b>');
  });

  it('marks arriving and leaving relative to a stop', () => {
    expect(buildTransitItem(view, 1).querySelector('.transit-route')!.textContent).toContain('Arriving: Tokyo to Kyoto');
    expect(buildTransitItem(view, 0).querySelector('.transit-route')!.textContent).toContain('Leaving: Tokyo to Kyoto');
    expect(buildTransitItem(view).querySelector('.transit-route')!.textContent).toBe(' Tokyo to Kyoto');
  });

  it('shows the booking reference only when the payload had one', () => {
    expect(buildTransitItem(view).querySelector('.transit-ref')!.textContent).toBe('Booking reference ZXC987');
    const pub = transitLegViews([leg()], stops)[0]!;
    expect(buildTransitItem(pub).querySelector('.transit-ref')).toBeNull();
  });

  it('hides the enclosing section when there is nothing to show', () => {
    document.body.innerHTML = '<section data-transits><ol id="l"></ol></section>';
    const list = document.getElementById('l')!;
    const section = list.closest<HTMLElement>('[data-transits]')!;
    renderTransitList(list, [view]);
    expect(section.hidden).toBe(false);
    expect(list.children).toHaveLength(1);
    renderTransitList(list, []);
    expect(section.hidden).toBe(true);
    expect(list.children).toHaveLength(0);
  });
});
