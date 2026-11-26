import type { CatalogValue } from '../types';

/**
 * English, area `mapsheet`: the words of the anchored day list over the map (WP-15, pages/trip-edit/ui/mapSheet.ts), loaded
 * with that lazy chunk when someone opens the editor with `?layout=sheet`. Keys are flat, `mapsheet.element`; `{name}`
 * placeholders. Add a key here first, then its Spanish in `../es/mapsheet.ts`.
 */
export const en = {
  'mapsheet.region': 'Day list',
  'mapsheet.handle': '{summary}, day list, {position}',
  'mapsheet.pos.closed': 'closed',
  'mapsheet.pos.half': 'half open',
  'mapsheet.pos.full': 'fully open',
  'mapsheet.up': 'Up',
  'mapsheet.upSr': 'raise the day list',
  'mapsheet.down': 'Down',
  'mapsheet.downSr': 'lower the day list',
  'mapsheet.empty': 'no places yet',
  'mapsheet.said': 'Day list {position}.',
  'mapsheet.noDay': 'Day list',
} as const satisfies Record<string, CatalogValue>;
