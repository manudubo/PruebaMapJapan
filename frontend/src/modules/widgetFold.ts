/**
 * News and events are the least useful part of a city page on a phone, so their cards are disclosures (`<details>`) that
 * start closed there and open on a wider screen. The summary is the card's heading, the state is the native one (a screen
 * reader says expanded or collapsed) and the whole 44px row toggles it. Without script the cards stay open.
 */
export const PHONE_QUERY = '(max-width: 768px)';

export function foldOnPhone(root: ParentNode = document): void {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(PHONE_QUERY).matches) return;
  root.querySelectorAll<HTMLDetailsElement>('details.widget-fold').forEach((d) => {
    d.open = false;
  });
}

/** The trip page: secondary cards (weather, news, events) start closed at every width, so the itinerary and the map lead. */
export function foldAll(root: ParentNode = document): void {
  root.querySelectorAll<HTMLDetailsElement>('details.widget-fold').forEach((d) => {
    d.open = false;
  });
}
