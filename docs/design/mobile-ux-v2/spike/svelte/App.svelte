<script>
  import Row from './Row.svelte';
  import { makeItems, T } from '../shared/data.js';
  let items = $state(makeItems(200));
  let status = $state(T.saved);
  let undo = $state(null);
  let saveTimer = 0, snackTimer = 0;
  function touchSave() {
    status = T.saving;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { status = T.saved; }, 600);
  }
  function move(id, delta) {
    const i = items.findIndex((x) => x.id === id), j = i + delta;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    touchSave();
  }
  function remove(id) {
    const i = items.findIndex((x) => x.id === id);
    undo = { item: $state.snapshot(items[i]), index: i };
    items.splice(i, 1);
    touchSave();
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => { undo = null; }, 6000);
  }
  function doUndo() {
    if (!undo) return;
    items.splice(Math.min(undo.index, items.length), 0, undo.item);
    undo = null;
    touchSave();
  }
</script>
<header><h1>Day 1</h1><span class="status" role="status">{status}</span></header>
<ul class="list">
  {#each items as item, i (item.id)}
    <Row {item} index={i} count={items.length} onmove={move} onremove={remove} ondirty={touchSave} />
  {/each}
</ul>
{#if undo}
  <div class="snack" role="status"><span>{T.deleted}</span><button type="button" data-role="undo" onclick={doUndo}>{T.undo}</button></div>
{/if}
