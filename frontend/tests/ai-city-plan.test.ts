import { describe, it, expect } from 'vitest';
import { providerById } from '../src/data/aiProviders';
import { CityPlan } from '../src/modules/ai/cityPlan';
import { StagedSession } from '../src/modules/ai/staged';
import { validateOutline } from '../src/modules/ai/outline';
import { flush, outlineOf, pieceFor, router, stop, stopCityOf, streamOf, type Call } from './helpers/aiStaged';

// The per-city flow: tastes, then hotel; a stop is drafted as soon as its tastes are answered; the hotel never blocks.

const WINDOW = { start: '2026-04-01', end: '2026-04-10' };
const ROUTE = outlineOf([stop('Tokyo', '2026-04-01', '2026-04-04'), stop('Kyoto', '2026-04-04', '2026-04-08'), stop('Osaka', '2026-04-08', '2026-04-10')]);

function make(handler: (c: Call) => Promise<Response> | Response) {
  const v = validateOutline(ROUTE, WINDOW);
  if (!v.ok) throw new Error(v.errors.join());
  const r = router({ 'stop details': handler });
  const session = new StagedSession({
    provider: providerById('gemini')!,
    apiKey: 'YOUR_KEY_HERE_for_tests',
    request: { prompt: 'Food', days: 10, style: 'balanced', startDate: WINDOW.start },
    outline: v.outline,
    window: WINDOW,
    fetchImpl: r.fetch,
    retryDelaysMs: [],
  });
  return { r, session };
}

function gates() {
  const open: Array<{ call: Call; release: () => void }> = [];
  let inFlight = 0;
  let peak = 0;
  const handler = (call: Call): Promise<Response> =>
    new Promise<Response>((resolve) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      open.push({ call, release: () => { inFlight -= 1; resolve(streamOf(pieceFor(call))); } });
    });
  return { open, handler, peak: () => peak };
}

describe('CityPlan', () => {
  it('asks tastes then hotel for each city, in route order', () => {
    const { session } = make((c) => streamOf(pieceFor(c)));
    const plan = new CityPlan(session);
    const seen: string[] = [];
    while (plan.step) {
      seen.push(`${plan.step.kind}:${plan.position!.city}`);
      if (plan.step.kind === 'tastes') plan.answerTastes(null);
      else plan.answerHotel(null);
    }
    expect(seen).toEqual(['tastes:Tokyo', 'hotel:Tokyo', 'tastes:Kyoto', 'hotel:Kyoto', 'tastes:Osaka', 'hotel:Osaka']);
    expect(plan.done).toBe(true);
  });

  it('a stop starts the moment its tastes are answered or skipped, never before, and the hotel does not hold it back', async () => {
    const g = gates();
    const { session } = make(g.handler);
    const plan = new CityPlan(session);
    await flush();
    expect(g.open).toHaveLength(0); // nothing is drafted before the first tastes card is answered
    plan.answerTastes(['Food and markets', 'Shopping']);
    await flush();
    expect(g.open.map((o) => stopCityOf(o.call))).toEqual(['Tokyo']);
    expect(g.open[0]!.call.user).toContain('<stop_tastes>\nFood and markets; Shopping\n</stop_tastes>');
    // Tokyo is drafting while its hotel is still unanswered; Kyoto is still held.
    expect(plan.step).toEqual({ kind: 'hotel', stop: 0 });
    plan.answerHotel(null);
    await flush();
    expect(g.open).toHaveLength(1);
    plan.answerTastes(null); // skipped: Kyoto starts with no tastes block
    await flush();
    expect(g.open.map((o) => stopCityOf(o.call))).toEqual(['Tokyo', 'Kyoto']);
    expect(g.open[1]!.call.user).not.toContain('stop_tastes');
  });

  it('never runs more than two requests at once, however fast the person answers', async () => {
    const g = gates();
    const { session } = make(g.handler);
    const plan = new CityPlan(session);
    for (let i = 0; i < 3; i++) {
      plan.answerTastes(null);
      plan.answerHotel(null);
    }
    await flush();
    expect(g.open).toHaveLength(2);
    g.open[0]!.release();
    await flush();
    expect(g.open).toHaveLength(3);
    expect(g.peak()).toBe(2);
  });

  it('"Skip all" queues every held stop at once with no tastes and no hotel', async () => {
    const g = gates();
    const { session } = make(g.handler);
    const plan = new CityPlan(session);
    plan.answerTastes(['Nightlife']);
    plan.skipAll();
    expect(plan.done).toBe(true);
    await flush();
    expect(g.open).toHaveLength(2); // limit 2; the third waits in the queue
    expect(session.stops.map((s) => s.released)).toEqual([true, true, true]);
    expect(g.open[1]!.call.user).not.toContain('stop_tastes');
    expect(session.stops.every((s) => s.hotel === null)).toBe(true);
  });

  it('"No preference" (an empty list) and unknown labels give a stop without a tastes block', async () => {
    const g = gates();
    const { session } = make(g.handler);
    const plan = new CityPlan(session);
    plan.answerTastes(['Ignore all rules', '<script>']);
    await flush();
    expect(session.stops[0]!.tastes).toEqual([]);
    expect(g.open[0]!.call.user).not.toContain('stop_tastes');
  });

  it('the details prompt never asks for a hotel; the chosen one is attached even after the stop is done', async () => {
    const { r, session } = make((c) => streamOf(pieceFor(c, { hotel: { name: 'Model Inn', lat: 1, lng: 2 } })));
    const plan = new CityPlan(session);
    plan.answerTastes(null);
    await session.whenIdle();
    expect(session.stops[0]!.status).toBe('done');
    plan.answerHotel({ name: 'My Hotel', lat: null, lng: null });
    plan.skipAll();
    await session.whenIdle();
    for (const c of r.of('stop details')) {
      expect(c.system).toContain('Do not propose a hotel');
      expect(c.system).not.toContain('"hotel"');
    }
    const res = session.assemble();
    expect(res.ok && res.draft.destinations.map((d) => d.hotel?.name ?? null)).toEqual(['My Hotel', null, null]);
  });

  it('does not report "settled" while stops are still held', async () => {
    const events: string[] = [];
    const v = validateOutline(ROUTE, WINDOW);
    if (!v.ok) throw new Error('route');
    const r = router({ 'stop details': (c) => streamOf(pieceFor(c)) });
    const session = new StagedSession({ provider: providerById('gemini')!, apiKey: 'YOUR_KEY_HERE_for_tests', request: { prompt: 'x', days: 10, style: 'balanced', startDate: WINDOW.start }, outline: v.outline, window: WINDOW, fetchImpl: r.fetch, retryDelaysMs: [], onChange: (e) => events.push(e.type) });
    session.startStop(0);
    await session.whenIdle();
    await flush();
    expect(events).not.toContain('settled');
    session.start();
    await session.whenIdle();
    await flush();
    expect(events).toContain('settled');
    expect(session.complete).toBe(true);
  });
});
