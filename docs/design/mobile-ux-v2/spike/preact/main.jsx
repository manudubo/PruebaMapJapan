import '../shared/style.css';
import { render } from 'preact';
import { signal, useSignal } from '@preact/signals';
import { startMark, endMark } from '../shared/harness.js';
import { makeItems, ICONS, T } from '../shared/data.js';

// ?naive=1: plain useState-style data (typing re-renders the whole list); default: per-item signals.
const NAIVE = new URLSearchParams(location.search).has('naive');
const mk = () => makeItems(200).map((x) => (NAIVE ? x : { ...x, name: signal(x.name), time: signal(x.time), notes: signal(x.notes) }));
const items = signal(mk());
const status = signal(T.saved);
const undo = signal(null);
let saveTimer = 0, snackTimer = 0;
const touchSave = () => { status.value = T.saving; clearTimeout(saveTimer); saveTimer = setTimeout(() => { status.value = T.saved; }, 600); };
const move = (id, d) => {
  const a = items.value.slice(); const i = a.findIndex((x) => x.id === id), j = i + d;
  if (j < 0 || j >= a.length) return;
  [a[i], a[j]] = [a[j], a[i]]; items.value = a; touchSave();
};
const remove = (id) => {
  const i = items.value.findIndex((x) => x.id === id);
  undo.value = { item: items.value[i], index: i };
  items.value = items.value.filter((x) => x.id !== id); touchSave();
  clearTimeout(snackTimer); snackTimer = setTimeout(() => { undo.value = null; }, 6000);
};
const doUndo = () => {
  const u = undo.value; if (!u) return;
  const a = items.value.slice(); a.splice(Math.min(u.index, a.length), 0, u.item);
  items.value = a; undo.value = null; touchSave();
};
const set = (item, k, v) => {
  if (NAIVE) items.value = items.value.map((x) => (x.id === item.id ? { ...x, [k]: v } : x)); else item[k].value = v;
  touchSave();
};
const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

function Row({ item, index, count }) {
  const open = useSignal(false);
  const det = useSignal(false);
  return (
    <li class={'row' + (open.value ? ' menu' : '')} data-key={item.id}>
      <div class="main">
        <button type="button" class="grip" data-role="grip" aria-label="Drag"><Icon d={ICONS.grip} /></button>
        <button type="button" class="num" data-role="num">{index + 1}</button>
        <input type="text" data-role="name" aria-label="Name" value={item.name} onInput={(e) => set(item, 'name', e.currentTarget.value)} />
        <input type="time" data-role="time" aria-label="Time" value={item.time} onChange={(e) => set(item, 'time', e.currentTarget.value)} />
        <button type="button" data-role="more" aria-expanded={open.value} onClick={() => { open.value = !open.value; }}><Icon d={ICONS.more} /></button>
      </div>
      <div class="sub">
        <span class="tags">{item.tags.map((t) => <span key={t}>{t}</span>)}</span>
        <button type="button" data-role="toggle" aria-expanded={det.value} onClick={() => { det.value = !det.value; }}>{T.details}</button>
      </div>
      <div class="extra" role="group">
        <button type="button" class="ib" data-role="up" disabled={index === 0} onClick={() => move(item.id, -1)}><Icon d={ICONS.up} /> {T.up}</button>
        <button type="button" class="ib" data-role="down" disabled={index === count - 1} onClick={() => move(item.id, 1)}><Icon d={ICONS.down} /> {T.down}</button>
        <button type="button" class="ib danger" data-role="delete" onClick={() => remove(item.id)}><Icon d={ICONS.trash} /> {T.del}</button>
      </div>
      <div class="details" hidden={!det.value}><textarea data-role="notes" value={item.notes} onInput={(e) => set(item, 'notes', e.currentTarget.value)} /></div>
    </li>
  );
}
function App() {
  const list = items.value;
  return (<>
    <header><h1>Day 1</h1><span class="status" role="status">{status}</span></header>
    <ul class="list">{list.map((it, i) => <Row key={it.id} item={it} index={i} count={list.length} />)}</ul>
    {undo.value && <div class="snack" role="status"><span>{T.deleted}</span><button type="button" data-role="undo" onClick={doUndo}>{T.undo}</button></div>}
  </>);
}
startMark();
render(<App />, document.getElementById('app'));
endMark();
