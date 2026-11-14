const PLACES = ['Senso-ji', 'Meiji Jingu', 'Shibuya Crossing', 'Tsukiji Outer Market', 'Ueno Park', 'teamLab Planets', 'Akihabara', 'Shinjuku Gyoen', 'Tokyo Skytree', 'Nezu Shrine'];
const TAGS = ['Food', 'Temple', 'Optional', 'Shopping', 'Museum'];
export function makeItems(n = 200) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      id: 'a' + i,
      name: PLACES[i % PLACES.length] + ' ' + (i + 1),
      time: String(8 + (i % 12)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'),
      tags: [TAGS[i % 5], TAGS[(i + 2) % 5]],
      notes: 'Notes for activity ' + (i + 1),
    });
  }
  return out;
}
export const ICONS = {
  grip: 'M9 5h2v2H9zM13 5h2v2h-2zM9 11h2v2H9zM13 11h2v2h-2zM9 17h2v2H9zM13 17h2v2h-2z',
  more: 'M5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2z',
  up: 'M12 6l-6 8h12z',
  down: 'M12 18l6-8H6z',
  trash: 'M6 7h12M9 7V5h6v2M8 7l1 12h6l1-12',
};
export const T = { details: 'Details', more: 'More', up: 'Move up', down: 'Move down', del: 'Delete', undo: 'Undo', deleted: 'Activity deleted', saving: 'Saving', saved: 'Saved' };
