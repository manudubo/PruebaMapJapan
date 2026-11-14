// Shared measurement hooks. Identical in every candidate.
window.__lat = [];
window.__long = [];
try {
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: true });
} catch {}
function label(e) {
  const el = e.target && e.target.closest ? e.target.closest('[data-role]') : null;
  return (e.type) + ':' + (el ? el.getAttribute('data-role') : '?');
}
for (const type of ['click', 'input']) {
  document.addEventListener(type, (e) => {
    const ts = e.timeStamp;
    const lb = label(e);
    requestAnimationFrame(() => setTimeout(() => window.__lat.push({ l: lb, d: performance.now() - ts }), 0));
  }, true);
}
export function startMark() { window.__t0 = performance.now(); }
export function endMark() {
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = performance.now(); }));
}
