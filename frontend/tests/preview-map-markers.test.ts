import { describe, it, expect, afterEach } from 'vitest';
import { PreviewMap, type MapView } from '@/pages/trip-edit/ui/previewMap';
import type { PreviewGroup, PreviewItem } from '@/pages/trip-edit/previewModel';

/**
 * WP-14: the city preview keeps its Leaflet markers by place key. Reordering or deleting a place touches the markers whose
 * number changed (their text), never rebuilds all of them: that rebuild was the cost that put a reorder at 280 ms with the
 * desktop preview visible (docs/design/mobile-ux-v2/WP-08-editor-performance.md).
 */

const item = (key: string, label: string, i: number, extra: Partial<PreviewItem> = {}): PreviewItem => ({
  key, name: `Place ${key}`, notes: null, time: null, label, optional: false, generic: false,
  coords: [35 + i * 0.01, 135 + i * 0.01], mapsUrl: null, directionsUrl: null, ...extra,
});

function view(items: PreviewItem[], groupLabel = 'Day 1'): MapView {
  const group: PreviewGroup = { key: 'g', date: '2026-02-22', label: groupLabel, color: '#ff3b30', hasOptions: false, items };
  return {
    kind: 'city', editable: true, groups: [group],
    city: { key: 'c', name: 'Kyoto', center: [35, 135], zoom: 12, hotel: null, chips: [], groups: [group] },
  };
}

const handlers = { onSelectStop: () => {}, onSelectItem: () => {}, onPick: () => {}, onDragEnd: () => {} };

function mounted(): PreviewMap {
  const el = document.createElement('div');
  el.style.width = '400px';
  el.style.height = '300px';
  document.body.append(el);
  return new PreviewMap(el, handlers);
}

const faces = (m: PreviewMap): string[] =>
  [...m.map.getContainer().querySelectorAll<HTMLElement>('.leaflet-marker-icon')]
    .map((e) => `${e.getAttribute('title')}:${e.querySelector('.numbered-marker')?.textContent}`)
    .sort();
const icons = (m: PreviewMap): Element[] => [...m.map.getContainer().querySelectorAll('.leaflet-marker-icon')];

afterEach(() => { document.body.innerHTML = ''; });

describe('PreviewMap city markers', () => {
  it('keeps the marker elements of places that did not change and renumbers the ones that did', () => {
    const m = mounted();
    m.render(view([item('a', '1', 0), item('b', '2', 1), item('c', '3', 2), item('d', '4', 3)]));
    const before = icons(m);
    expect(before).toHaveLength(4);
    // c moved up one place: b and c swap numbers, a and d are untouched
    m.render(view([item('a', '1', 0), item('c', '2', 2), item('b', '3', 1), item('d', '4', 3)]));
    const after = icons(m);
    expect(after).toHaveLength(4);
    for (const el of before) expect(after).toContain(el); // no marker was rebuilt
    expect(faces(m)).toEqual(['Place a:1', 'Place b:3', 'Place c:2', 'Place d:4']);
  });

  it('removes the marker of a deleted place and keeps the others', () => {
    const m = mounted();
    m.render(view([item('a', '1', 0), item('b', '2', 1), item('c', '3', 2)]));
    const [first, , third] = icons(m);
    m.render(view([item('a', '1', 0), item('c', '2', 2)]));
    expect(icons(m)).toHaveLength(2);
    expect(icons(m)).toContain(first);
    expect(icons(m)).toContain(third);
    expect(faces(m)).toEqual(['Place a:1', 'Place c:2']);
    expect(m.hasMarkers()).toBe(true);
  });

  it('rebuilds a marker whose name or position changed, and draws a new place', () => {
    const m = mounted();
    m.render(view([item('a', '1', 0)]));
    const [one] = icons(m);
    m.render(view([item('a', '1', 0, { name: 'Renamed' }), item('b', '2', 1)]));
    expect(icons(m)).toHaveLength(2);
    expect(icons(m)).not.toContain(one);
    expect(faces(m)).toEqual(['Place b:2', 'Renamed:1']);
  });

  it('the popup of a renumbered place shows its new number and day', () => {
    const m = mounted();
    m.render(view([item('a', '1', 0, { optional: true, label: 'A' }), item('b', '2', 1)]));
    m.render(view([item('a', 'A', 0, { optional: true }), item('b', '1', 1)], 'Day 2'));
    m.openItem('b');
    const popup = m.map.getContainer().querySelector('.leaflet-popup-content');
    expect(popup?.textContent).toContain('Day 2');
  });

  it('a route view clears the city markers and a city view draws them again', () => {
    const m = mounted();
    m.render(view([item('a', '1', 0)]));
    m.render({ kind: 'route', stops: [{ key: 's', label: 'Kyoto', number: 1, color: '#ff3b30', coords: [35, 135], dates: null } as never], selectedKey: null });
    expect(faces(m)).toEqual(['Kyoto:1']);
    m.render(view([item('a', '1', 0)]));
    expect(faces(m)).toEqual(['Place a:1']);
  });
});
