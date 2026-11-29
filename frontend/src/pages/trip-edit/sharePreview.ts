/**
 * What a public link shows (DP-02): the free-text notes and URLs of a trip are published too, and
 * can hold booking references, phone numbers or other people's details. The Share step lists them
 * before the person turns the link on. Pure; the view only renders what this returns.
 *
 * The public page shows the trip as the owner sees it (itinerary, hotels, notes, links), so the
 * preview is derived from the same editor trip, never from a second copy of the rules.
 */

import { plural, t } from '@/i18n';
import type { ETrip } from './model';

export interface PublishedItem {
  /** Where it sits: "Kyoto, 2026-02-22" or "Hotel in Kyoto". */
  where: string;
  /** What kind of text it is. */
  kind: 'note' | 'link';
  /** The text exactly as it will be shown. */
  text: string;
}

export interface PublishedPreview {
  /** Always public when the trip is: name, description, dates, stops, places, hotels. */
  tripName: string;
  description: string | null;
  cities: number;
  places: number;
  hotels: number;
  notes: PublishedItem[];
  links: PublishedItem[];
}

const clean = (v: string | null | undefined): string => (v ?? '').trim();

export function publishedPreview(trip: ETrip): PublishedPreview {
  const notes: PublishedItem[] = [];
  const links: PublishedItem[] = [];
  let places = 0;
  let hotels = 0;
  for (const d of trip.destinations) {
    if (d.hotel) {
      hotels += 1;
      const url = clean(d.hotel.url);
      if (url) links.push({ where: t('editor.share.hotelIn', { city: d.city_name }), kind: 'link', text: url });
    }
    for (const day of d.days) {
      for (const a of day.activities) {
        places += 1;
        const where = `${a.name}, ${d.city_name}, ${day.date}`;
        const note = clean(a.notes);
        if (note) notes.push({ where, kind: 'note', text: note });
        const url = clean(a.maps_url);
        if (url) links.push({ where, kind: 'link', text: url });
      }
    }
  }
  const cover = clean(trip.cover_image_url);
  if (cover) links.push({ where: t('editor.share.coverImage'), kind: 'link', text: cover });
  // An uploaded photo is published with the trip: anyone with the link can see that picture.
  else if (trip.cover_version) links.push({ where: t('editor.share.coverImage'), kind: 'link', text: t('editor.share.coverPhoto') });
  return {
    tripName: trip.name,
    description: clean(trip.description) || null,
    cities: trip.destinations.length,
    places,
    hotels,
    notes,
    links,
  };
}

/** One sentence for the summary line of the preview. */
export function previewSummary(p: PublishedPreview): string {
  const n = p.notes.length;
  const l = p.links.length;
  return t('editor.preview.summary', {
    destinations: plural('editor.count.destinations', p.cities),
    places: plural('editor.count.places', p.places),
    hotels: plural('editor.count.hotels', p.hotels),
    notes: plural('editor.count.notes', n),
    links: plural('editor.count.links', l),
  });
}
