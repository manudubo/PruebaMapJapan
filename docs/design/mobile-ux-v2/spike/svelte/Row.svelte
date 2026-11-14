<script>
  import { ICONS, T } from '../shared/data.js';
  let { item, index, count, onmove, onremove, ondirty } = $props();
  let open = $state(false);
  let det = $state(false);
</script>
<li class="row" class:menu={open} data-key={item.id}>
  <div class="main">
    <button type="button" class="grip" data-role="grip" aria-label="Drag"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.grip}/></svg></button>
    <button type="button" class="num" data-role="num">{index + 1}</button>
    <input type="text" data-role="name" aria-label="Name" bind:value={item.name} oninput={ondirty} />
    <input type="time" data-role="time" aria-label="Time" bind:value={item.time} onchange={ondirty} />
    <button type="button" data-role="more" aria-expanded={open} onclick={() => (open = !open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.more}/></svg></button>
  </div>
  <div class="sub">
    <span class="tags">{#each item.tags as t}<span>{t}</span>{/each}</span>
    <button type="button" data-role="toggle" aria-expanded={det} onclick={() => (det = !det)}>{T.details}</button>
  </div>
  <div class="extra" role="group">
    <button type="button" class="ib" data-role="up" disabled={index === 0} onclick={() => onmove(item.id, -1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.up}/></svg> {T.up}</button>
    <button type="button" class="ib" data-role="down" disabled={index === count - 1} onclick={() => onmove(item.id, 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.down}/></svg> {T.down}</button>
    <button type="button" class="ib danger" data-role="delete" onclick={() => onremove(item.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.trash}/></svg> {T.del}</button>
  </div>
  <div class="details" hidden={!det}><textarea data-role="notes" bind:value={item.notes} oninput={ondirty}></textarea></div>
</li>
