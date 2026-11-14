import '../shared/style.css';
import { render, For, Show } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { startMark, endMark } from '../shared/harness.js';
import { makeItems, ICONS, T } from '../shared/data.js';

const Icon = (p) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={p.d} /></svg>;

function App() {
  const [state, setState] = createStore({ items: makeItems(200) });
  const [status, setStatus] = createSignal(T.saved);
  const [undo, setUndo] = createSignal(null);
  let saveTimer = 0, snackTimer = 0;
  const touchSave = () => { setStatus(T.saving); clearTimeout(saveTimer); saveTimer = setTimeout(() => setStatus(T.saved), 600); };
  const move = (id, delta) => {
    const i = state.items.findIndex((x) => x.id === id), j = i + delta;
    if (j < 0 || j >= state.items.length) return;
    setState('items', (arr) => { const c = arr.slice(); [c[i], c[j]] = [c[j], c[i]]; return c; });
    touchSave();
  };
  const remove = (id) => {
    const i = state.items.findIndex((x) => x.id === id);
    setUndo({ item: state.items[i], index: i });
    setState('items', (arr) => arr.filter((x) => x.id !== id));
    touchSave();
    clearTimeout(snackTimer); snackTimer = setTimeout(() => setUndo(null), 6000);
  };
  const doUndo = () => {
    const u = undo(); if (!u) return;
    setState('items', (arr) => { const c = arr.slice(); c.splice(Math.min(u.index, c.length), 0, u.item); return c; });
    setUndo(null); touchSave();
  };
  return (<>
    <header><h1>Day 1</h1><span class="status" role="status">{status()}</span></header>
    <ul class="list">
      <For each={state.items}>{(item, i) => {
        const [open, setOpen] = createSignal(false);
        const [det, setDet] = createSignal(false);
        return (
          <li class="row" classList={{ menu: open() }} data-key={item.id}>
            <div class="main">
              <button type="button" class="grip" data-role="grip" aria-label="Drag"><Icon d={ICONS.grip} /></button>
              <button type="button" class="num" data-role="num">{i() + 1}</button>
              <input type="text" data-role="name" aria-label="Name" value={item.name} onInput={(e) => { setState('items', (x) => x.id === item.id, 'name', e.currentTarget.value); touchSave(); }} />
              <input type="time" data-role="time" aria-label="Time" value={item.time} onChange={(e) => { setState('items', (x) => x.id === item.id, 'time', e.currentTarget.value); touchSave(); }} />
              <button type="button" data-role="more" aria-expanded={open()} onClick={() => setOpen(!open())}><Icon d={ICONS.more} /></button>
            </div>
            <div class="sub">
              <span class="tags"><For each={item.tags}>{(t) => <span>{t}</span>}</For></span>
              <button type="button" data-role="toggle" aria-expanded={det()} onClick={() => setDet(!det())}>{T.details}</button>
            </div>
            <div class="extra" role="group">
              <button type="button" class="ib" data-role="up" disabled={i() === 0} onClick={() => move(item.id, -1)}><Icon d={ICONS.up} /> {T.up}</button>
              <button type="button" class="ib" data-role="down" disabled={i() === state.items.length - 1} onClick={() => move(item.id, 1)}><Icon d={ICONS.down} /> {T.down}</button>
              <button type="button" class="ib danger" data-role="delete" onClick={() => remove(item.id)}><Icon d={ICONS.trash} /> {T.del}</button>
            </div>
            <div class="details" hidden={!det()}><textarea data-role="notes" value={item.notes} onInput={(e) => { setState('items', (x) => x.id === item.id, 'notes', e.currentTarget.value); touchSave(); }} /></div>
          </li>);
      }}</For>
    </ul>
    <Show when={undo()}><div class="snack" role="status"><span>{T.deleted}</span><button type="button" data-role="undo" onClick={doUndo}>{T.undo}</button></div></Show>
  </>);
}
startMark();
render(() => <App />, document.getElementById('app'));
endMark();
