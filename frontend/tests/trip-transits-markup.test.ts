import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// TRANSIT-01: tripDetail.ts fills these containers by id; a rename in the page must not silently
// leave the legs unrendered.
const html = readFileSync(resolve(__dirname, '../trip.html'), 'utf8');
const source = readFileSync(resolve(__dirname, '../src/pages/tripDetail.ts'), 'utf8');

describe('trip.html transit sections', () => {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  it.each(['overview-transit-list', 'city-transit-list'])('has #%s inside a hidden [data-transits] section that tripDetail fills', (id) => {
    const list = doc.getElementById(id);
    expect(list).not.toBeNull();
    const section = list!.closest('[data-transits]');
    expect(section).not.toBeNull();
    expect(section!.hasAttribute('hidden')).toBe(true);
    expect(source).toContain(`'${id}'`);
  });

  it('labels each section with a heading', () => {
    for (const section of doc.querySelectorAll('[data-transits]')) {
      const labelledBy = section.getAttribute('aria-labelledby')!;
      expect(doc.getElementById(labelledBy)?.textContent?.trim()).toBeTruthy();
    }
  });

  it('the city section sits right after the destination tabs', () => {
    const tabs = doc.getElementById('dest-tabs')!;
    expect(tabs.nextElementSibling?.hasAttribute('data-transits')).toBe(true);
  });
});
