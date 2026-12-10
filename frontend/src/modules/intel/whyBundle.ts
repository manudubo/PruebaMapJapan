/**
 * One lazy import for the suggestion cards' "why" line (V4-07): the maths, the distance format and the texts (area `hints`),
 * so the editor's city view carries a single dynamic import for them instead of three.
 */
import '@/i18n/areas/hints';

export { suggestionWhy } from './suggestWhy';
export { formatKm } from './travel';
