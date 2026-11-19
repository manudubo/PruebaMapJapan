import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { edgeScrollStep, makeSortable } from '@/pages/trip-edit/ui/sortable';
import { h } from '@/pages/trip-edit/ui/h';

/**
 * WP-14: what `enhance` adds to the sortable list (edge scrolling, Escape, keyboard pick-up), and that without it the list
 * behaves exactly as before (Space and Escape do nothing, no scrolling).
 */

function list(n: number): HTMLElement {
  const ul = h('ul');
  for (let i = 0; i < n; i++) {
    const li = h('li', { class: 'row' }, h('button', { class: 'grip', type: 'button', text: `grip${i}` }));
    li.dataset['key'] = `k${i}`;
    ul.appendChild(li);
  }
  document.body.appendChild(ul);
  return ul;
}
const grip = (ul: HTMLElement, i: number): HTMLElement => ul.children[i]!.querySelector<HTMLElement>('.grip')!;
const key = (el: Element, k: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(e);
  return e;
};
const ptr = (type: string, y = 0): Event =>
  Object.assign(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: y, button: 0 }), { pointerId: 1, pointerType: 'touch' });

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('edgeScrollStep', () => {
  it('is 0 in the middle of the screen, negative at the top edge and positive at the bottom edge', () => {
    expect(edgeScrollStep(400, 800)).toBe(0);
    expect(edgeScrollStep(10, 800)).toBeLessThan(0);
    expect(edgeScrollStep(790, 800)).toBeGreaterThan(0);
  });
  it('goes faster the closer to the edge, and never above 18 px a frame', () => {
    expect(Math.abs(edgeScrollStep(5, 800))).toBeGreaterThan(Math.abs(edgeScrollStep(50, 800)));
    expect(edgeScrollStep(-200, 800)).toBe(-18);
    expect(edgeScrollStep(5000, 800)).toBe(18);
  });
  it('treats the bar at the bottom as the bottom edge', () => {
    expect(edgeScrollStep(760, 800, 56)).toBeGreaterThan(0); // the pointer is over the bar: scroll
    expect(edgeScrollStep(700, 800, 56)).toBeGreaterThan(0); // 44 px above the bar: inside the zone
    expect(edgeScrollStep(600, 800, 56)).toBe(0);
  });
});

describe('keyboard pick-up (enhance)', () => {
  it('Space picks up, the arrows move, Space drops, each spoken', () => {
    const ul = list(4);
    const onMove = vi.fn();
    const say = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say } });
    const down = key(grip(ul, 1), ' ');
    expect(down.defaultPrevented).toBe(true);
    expect(say).toHaveBeenLastCalledWith('pick', ul.children[1], 1, 4);
    key(grip(ul, 1), 'ArrowDown');
    expect(onMove).toHaveBeenCalledWith(1, 2);
    key(grip(ul, 1), 'Enter');
    expect(say).toHaveBeenLastCalledWith('drop', ul.children[1], 1, 4);
    // after a drop the next Space picks up again
    key(grip(ul, 1), ' ');
    expect(say).toHaveBeenLastCalledWith('pick', ul.children[1], 1, 4);
  });

  it('Escape puts the row back where it was picked up', () => {
    const ul = list(5);
    const onMove = vi.fn();
    const say = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say } });
    key(grip(ul, 1), ' '); // picked up at index 1
    // the owner moved it to index 3 and the list now has it there
    const row = ul.children[1]!;
    ul.insertBefore(row, ul.children[4]!);
    key(grip(ul, 3), 'Escape');
    expect(onMove).toHaveBeenLastCalledWith(3, 1);
    expect(say).toHaveBeenLastCalledWith('cancel', row, 1, 5);
    // not picked up any more: Escape is now ignored
    onMove.mockClear();
    key(grip(ul, 3), 'Escape');
    expect(onMove).not.toHaveBeenCalled();
  });

  it('Escape on a row that was never picked up does nothing and is not swallowed', () => {
    const ul = list(3);
    const say = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove: vi.fn(), enhance: { say } });
    const e = key(grip(ul, 0), 'Escape');
    expect(e.defaultPrevented).toBe(false);
    expect(say).not.toHaveBeenCalled();
  });

  it('moving focus to another place ends the pick-up', () => {
    const ul = list(3);
    const onMove = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say: vi.fn() } });
    key(grip(ul, 0), ' ');
    grip(ul, 2).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    key(grip(ul, 0), 'Escape');
    expect(onMove).not.toHaveBeenCalled();
  });

  it('without enhance, Space, Enter and Escape do nothing (the earlier behaviour)', () => {
    const ul = list(3);
    const onMove = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove });
    expect(key(grip(ul, 1), ' ').defaultPrevented).toBe(false);
    expect(key(grip(ul, 1), 'Enter').defaultPrevented).toBe(false);
    expect(key(grip(ul, 1), 'Escape').defaultPrevented).toBe(false);
    expect(onMove).not.toHaveBeenCalled();
    key(grip(ul, 1), 'ArrowUp');
    expect(onMove).toHaveBeenCalledWith(1, 0);
  });
});

describe('pointer drag (enhance)', () => {
  function rect(top: number): DOMRect {
    return { top, bottom: top + 40, height: 40, left: 0, right: 300, width: 300, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  }
  function rowsAt(ul: HTMLElement): void {
    [...ul.children].forEach((li, i) => { vi.spyOn(li, 'getBoundingClientRect').mockReturnValue(rect(i * 50)); });
  }

  it('Escape cancels a drag in progress: no move on release, marks cleared', () => {
    const ul = list(3);
    rowsAt(ul);
    const onMove = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say: vi.fn() } });
    grip(ul, 0).dispatchEvent(ptr('pointerdown', 20));
    grip(ul, 0).dispatchEvent(ptr('pointermove', 140));
    expect(ul.querySelector('.is-drop-after, .is-drop-before')).not.toBeNull();
    key(document.body, 'Escape');
    expect(ul.querySelector('.is-dragging, .is-drop-after, .is-drop-before')).toBeNull();
    grip(ul, 0).dispatchEvent(ptr('pointerup', 140));
    expect(onMove).not.toHaveBeenCalled();
  });

  it('holding near the bottom edge scrolls the page and the drop line follows', () => {
    vi.useFakeTimers();
    const ul = list(3);
    rowsAt(ul);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const scrollBy = vi.fn((..._a: number[]) => { /* the page moved: rows are 100 px higher now */ [...ul.children].forEach((li, i) => { vi.spyOn(li, 'getBoundingClientRect').mockReturnValue(rect(i * 50 - 100)); }); });
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    const onMove = vi.fn();
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say: vi.fn() } });
    grip(ul, 0).dispatchEvent(ptr('pointerdown', 20));
    grip(ul, 0).dispatchEvent(ptr('pointermove', 790));
    vi.advanceTimersByTime(40);
    expect(scrollBy).toHaveBeenCalled();
    expect(scrollBy.mock.calls[0]![1]).toBeGreaterThan(0);
    grip(ul, 0).dispatchEvent(ptr('pointerup', 790));
    expect(onMove).toHaveBeenCalledWith(0, 2);
    // released: no more scrolling
    const calls = scrollBy.mock.calls.length;
    vi.advanceTimersByTime(100);
    expect(scrollBy.mock.calls.length).toBe(calls);
  });

  it('hands the commit of a released drag to enhance.drop, and a key press does not go through it', () => {
    const ul = list(3);
    rowsAt(ul);
    const onMove = vi.fn();
    const drop = vi.fn((commit: () => void) => commit());
    makeSortable(ul, { handle: '.grip', onMove, enhance: { say: vi.fn(), drop } });
    grip(ul, 0).dispatchEvent(ptr('pointerdown', 20));
    grip(ul, 0).dispatchEvent(ptr('pointermove', 140));
    grip(ul, 0).dispatchEvent(ptr('pointerup', 140));
    expect(drop).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(0, 2);
    key(grip(ul, 1), 'ArrowUp');
    expect(drop).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  it('without enhance a drag near the edge does not scroll', () => {
    vi.useFakeTimers();
    const ul = list(3);
    rowsAt(ul);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const scrollBy = vi.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    makeSortable(ul, { handle: '.grip', onMove: vi.fn() });
    grip(ul, 0).dispatchEvent(ptr('pointerdown', 20));
    grip(ul, 0).dispatchEvent(ptr('pointermove', 790));
    vi.advanceTimersByTime(100);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
