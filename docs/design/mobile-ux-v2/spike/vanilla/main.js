import '../shared/style.css';
import { startMark, endMark } from '../shared/harness.js';
import { makeItems, ICONS, T } from '../shared/data.js';

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
let items = makeItems(200);
const rows = new Map();
let undo = null, snackTimer = 0, saveTimer = 0;

const app = document.getElementById('app');
app.innerHTML = `<header><h1>Day 1</h1><span class="status" role="status" id="status">${T.saved}</span></header><ul class="list" id="list"></ul><div id="snack-host"></div>`;
const list = app.querySelector('#list');
const status = app.querySelector('#status');
const snackHost = app.querySelector('#snack-host');

function touchSave() {
  status.textContent = T.saving;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { status.textContent = T.saved; }, 600);
}
function showSnack() {
  snackHost.innerHTML = `<div class="snack" role="status"><span>${T.deleted}</span><button type="button" data-role="undo">${T.undo}</button></div>`;
  snackHost.querySelector('button').addEventListener('click', doUndo);
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => { snackHost.innerHTML = ''; undo = null; }, 6000);
}
function doUndo() {
  if (!undo) return;
  items.splice(Math.min(undo.index, items.length), 0, undo.item);
  undo = null; snackHost.innerHTML = ''; touchSave(); sync();
}
function move(id, delta) {
  const i = items.findIndex((x) => x.id === id), j = i + delta;
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  touchSave(); sync();
}
function remove(id) {
  const i = items.findIndex((x) => x.id === id);
  undo = { item: items[i], index: i };
  items.splice(i, 1);
  touchSave(); showSnack(); sync();
}
function build(item) {
  const li = document.createElement('li');
  li.className = 'row'; li.dataset.key = item.id;
  li.innerHTML = `<div class="main"><button type="button" class="grip" data-role="grip" aria-label="Drag">${svg(ICONS.grip)}</button><button type="button" class="num" data-role="num"></button><input type="text" data-role="name" aria-label="Name"><input type="time" data-role="time" aria-label="Time"><button type="button" data-role="more" aria-expanded="false">${svg(ICONS.more)}</button></div>
  <div class="sub"><span class="tags">${item.tags.map((t) => `<span>${t}</span>`).join('')}</span><button type="button" data-role="toggle" aria-expanded="false">${T.details}</button></div>
  <div class="extra" role="group"><button type="button" class="ib" data-role="up">${svg(ICONS.up)} ${T.up}</button><button type="button" class="ib" data-role="down">${svg(ICONS.down)} ${T.down}</button><button type="button" class="ib danger" data-role="delete">${svg(ICONS.trash)} ${T.del}</button></div>
  <div class="details" hidden><textarea data-role="notes"></textarea></div>`;
  const q = (r) => li.querySelector(`[data-role="${r}"]`);
  const name = q('name'), time = q('time'), notes = q('notes');
  name.value = item.name; time.value = item.time; notes.value = item.notes;
  name.addEventListener('input', () => { item.name = name.value; touchSave(); });
  time.addEventListener('change', () => { item.time = time.value; touchSave(); });
  notes.addEventListener('input', () => { item.notes = notes.value; touchSave(); });
  q('more').addEventListener('click', () => { const o = li.classList.toggle('menu'); q('more').setAttribute('aria-expanded', String(o)); });
  q('toggle').addEventListener('click', () => { const d = li.querySelector('.details'); d.hidden = !d.hidden; q('toggle').setAttribute('aria-expanded', String(!d.hidden)); });
  q('up').addEventListener('click', () => move(item.id, -1));
  q('down').addEventListener('click', () => move(item.id, 1));
  q('delete').addEventListener('click', () => remove(item.id));
  return { li, num: q('num'), up: q('up'), down: q('down') };
}
// Keyed reconcile: reuse rows, move nodes only when out of place, drop rows no longer present.
function sync() {
  const live = new Set(items.map((x) => x.id));
  for (const [id, r] of rows) if (!live.has(id)) { r.li.remove(); rows.delete(id); }
  let cursor = list.firstChild;
  items.forEach((item, i) => {
    let r = rows.get(item.id);
    if (!r) { r = build(item); rows.set(item.id, r); }
    if (r.li !== cursor) list.insertBefore(r.li, cursor); else cursor = cursor.nextSibling;
    const n = String(i + 1);
    if (r.num.textContent !== n) r.num.textContent = n;
    r.up.disabled = i === 0; r.down.disabled = i === items.length - 1;
  });
}
startMark();
sync();
endMark();
