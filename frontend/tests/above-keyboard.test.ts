import { describe, it, expect, afterEach } from 'vitest';
import { planFit, fitAboveKeyboard, keyboardHeight, MIN_LIST_PX } from '@/modules/aboveKeyboard';

/** WP-06: the place-search results end above the on-screen keyboard (--jp-kb) and the field stays under the pinned header. */
describe('planFit', () => {
  const base = { viewport: 844, keyboard: 336, listTop: 459, listBottom: 565, fieldTop: 407, pinnedBottom: 96 };

  it('does nothing without a keyboard', () => {
    expect(planFit({ ...base, keyboard: 0, listBottom: 900 })).toEqual({ scrollBy: 0, maxHeight: null });
  });

  it('does nothing when the list already ends above the keyboard', () => {
    expect(planFit({ ...base, listBottom: 500 })).toEqual({ scrollBy: 0, maxHeight: null });
  });

  it('scrolls by what is missing when the field can move up that far', () => {
    // limit = 844 - 336 - 8 = 500; the list ends at 565: 65 px over, the field has 407 - 96 - 8 = 303 px of room
    expect(planFit(base)).toEqual({ scrollBy: 65, maxHeight: null });
  });

  it('never scrolls the field under the pinned header: the rest is taken off the list', () => {
    const fit = planFit({ ...base, listTop: 220, listBottom: 716, fieldTop: 150 });
    // over = 716 - 500 = 216; room = 150 - 96 - 8 = 46; 170 px left over: 496 - 170 = 326
    expect(fit).toEqual({ scrollBy: 46, maxHeight: 326 });
  });

  it('keeps at least one result on screen', () => {
    const fit = planFit({ ...base, listTop: 480, listBottom: 600, fieldTop: 100, pinnedBottom: 96 });
    expect(fit.maxHeight).toBe(MIN_LIST_PX);
  });
});

describe('fitAboveKeyboard', () => {
  afterEach(() => { document.documentElement.style.removeProperty('--jp-kb'); document.body.replaceChildren(); });

  it('reads --jp-kb from <html> and leaves a hidden list alone', () => {
    expect(keyboardHeight()).toBe(0);
    document.documentElement.style.setProperty('--jp-kb', '336px');
    expect(keyboardHeight()).toBe(336);
    const list = document.createElement('ul');
    const field = document.createElement('input');
    list.hidden = true;
    list.style.maxHeight = '10px';
    document.body.append(field, list);
    fitAboveKeyboard(list, field);
    expect(list.style.maxHeight).toBe('');
  });
});
