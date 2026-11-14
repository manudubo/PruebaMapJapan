import '../shared/style.css';
import { LitElement, html, svg, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { startMark, endMark } from '../shared/harness.js';
import { makeItems, ICONS, T } from '../shared/data.js';

const icon = (d) => svg`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${d}></path></svg>`;

class TeRow extends LitElement {
  static properties = { item: { attribute: false }, index: { type: Number }, count: { type: Number }, open: { state: true }, det: { state: true } };
  createRenderRoot() { return this; } // light DOM: shares the page CSS
  constructor() { super(); this.open = false; this.det = false; }
  fire(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true })); }
  render() {
    const it = this.item;
    return html`<li class="row ${this.open ? 'menu' : ''}" data-key=${it.id}>
      <div class="main">
        <button type="button" class="grip" data-role="grip" aria-label="Drag">${icon(ICONS.grip)}</button>
        <button type="button" class="num" data-role="num">${this.index + 1}</button>
        <input type="text" data-role="name" aria-label="Name" .value=${it.name} @input=${(e) => { it.name = e.target.value; this.fire('dirty'); }}>
        <input type="time" data-role="time" aria-label="Time" .value=${it.time} @change=${(e) => { it.time = e.target.value; this.fire('dirty'); }}>
        <button type="button" data-role="more" aria-expanded=${this.open} @click=${() => { this.open = !this.open; }}>${icon(ICONS.more)}</button>
      </div>
      <div class="sub">
        <span class="tags">${it.tags.map((t) => html`<span>${t}</span>`)}</span>
        <button type="button" data-role="toggle" aria-expanded=${this.det} @click=${() => { this.det = !this.det; }}>${T.details}</button>
      </div>
      <div class="extra" role="group">
        <button type="button" class="ib" data-role="up" ?disabled=${this.index === 0} @click=${() => this.fire('move', { id: it.id, d: -1 })}>${icon(ICONS.up)} ${T.up}</button>
        <button type="button" class="ib" data-role="down" ?disabled=${this.index === this.count - 1} @click=${() => this.fire('move', { id: it.id, d: 1 })}>${icon(ICONS.down)} ${T.down}</button>
        <button type="button" class="ib danger" data-role="delete" @click=${() => this.fire('remove', { id: it.id })}>${icon(ICONS.trash)} ${T.del}</button>
      </div>
      <div class="details" ?hidden=${!this.det}><textarea data-role="notes" .value=${it.notes} @input=${(e) => { it.notes = e.target.value; this.fire('dirty'); }}></textarea></div>
    </li>`;
  }
}
customElements.define('te-row', TeRow);

class TeApp extends LitElement {
  static properties = { items: { attribute: false }, status: { state: true }, undo: { state: true } };
  createRenderRoot() { return this; }
  constructor() { super(); this.items = makeItems(200); this.status = T.saved; this.undo = null; this.saveTimer = 0; this.snackTimer = 0; }
  touchSave() { this.status = T.saving; clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => { this.status = T.saved; }, 600); }
  onMove(e) {
    const { id, d } = e.detail; const a = this.items.slice(); const i = a.findIndex((x) => x.id === id), j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]]; this.items = a; this.touchSave();
  }
  onRemove(e) {
    const i = this.items.findIndex((x) => x.id === e.detail.id);
    this.undo = { item: this.items[i], index: i };
    this.items = this.items.filter((x) => x.id !== e.detail.id); this.touchSave();
    clearTimeout(this.snackTimer); this.snackTimer = setTimeout(() => { this.undo = null; }, 6000);
  }
  doUndo() {
    const u = this.undo; if (!u) return;
    const a = this.items.slice(); a.splice(Math.min(u.index, a.length), 0, u.item);
    this.items = a; this.undo = null; this.touchSave();
  }
  render() {
    const n = this.items.length;
    return html`<header><h1>Day 1</h1><span class="status" role="status">${this.status}</span></header>
      <ul class="list" @move=${this.onMove} @remove=${this.onRemove} @dirty=${() => this.touchSave()}>
        ${repeat(this.items, (x) => x.id, (x, i) => html`<te-row .item=${x} .index=${i} .count=${n}></te-row>`)}
      </ul>
      ${this.undo ? html`<div class="snack" role="status"><span>${T.deleted}</span><button type="button" data-role="undo" @click=${() => this.doUndo()}>${T.undo}</button></div>` : nothing}`;
  }
}
customElements.define('te-app', TeApp);
startMark();
document.getElementById('app').appendChild(document.createElement('te-app'));
endMark();
