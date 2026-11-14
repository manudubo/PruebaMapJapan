import type { Plugin } from 'vite';

// WP-02 (mobile UX phase 2, D-04): an honest message when a page's own module never starts.
//
// trip.html, trip-edit.html and dashboard.html carry only a skeleton and an h1 ("Loading trip...") until their
// entry module runs and sets `body.ready`. Opened offline for the first time, that module (and its chunks) is not
// in the cache: nothing runs, and the page stays on the h1 forever, with no banner and no way out.
//
// The guard below is a tiny inline script, so it needs nothing from the network and adds no file to the precache
// (only its bytes inside the three HTML files). It is injected here, from one source, instead of being pasted into
// three pages. CSP: script-src has no 'unsafe-inline'; cspPlugin (order 'post') hashes the inline scripts of the
// final HTML, this one included. Everything it draws is built with createElement/textContent.
//
// What it does, and why it is quiet on a healthy load:
//  - Nothing is added to the DOM until a trigger fires; a page that becomes ready first never shows or reflows
//    anything (no CLS). The cost on a healthy load is two timers and one capture-phase error listener.
//  - Triggers, all cancelled by `body.ready` (set by the page module when it starts):
//      offline (navigator.onLine === false) and a script or stylesheet request failed: after a 1 s grace;
//      offline and still not ready after OFFLINE_MS;
//      not ready after SLOW_MS, online or not.
//  - Offline: replaces the page with an alert ("No connection: this page is not available offline because it
//    was not opened before"), Try again and a link to Home. Online but slow: a status block above the
//    skeleton ("taking longer than usual"), same actions, the skeleton stays.
//  - It disappears (MutationObserver on body's class) the moment the module sets `body.ready`.
//  - Words: the page's catalog is a module and may be the very thing that failed, so a two-language mini
//    catalog travels inside the script. The language is resolved like src/i18n/locale.ts (saved choice, token
//    claim, browser languages, English; Spanish only when VITE_SPANISH_UI is not "false").
//
// Timing, measured (docs/design/mobile-ux-v2/WP-02-offline-cold.md): a healthy load reaches
// `body.ready` well under 8 s on 3G + 4x CPU, so a message at 8 s never covers a normal slow load for long and is
// removed as soon as the page starts; offline the answer is known at once (a failed request) so 3.5 s is only the
// fallback when no error event arrives.

export const BOOT_GUARD_PAGES: readonly string[] = ['dashboard.html', 'trip.html', 'trip-edit.html'];

/** Online but not started after this long: show the "taking longer than usual" block. */
export const BOOT_GUARD_SLOW_MS = 8000;
/** Offline and not started after this long (when no failed request was seen): show the offline message. */
export const BOOT_GUARD_OFFLINE_MS = 3500;
/** After a failed script/stylesheet request while offline: wait this long for the page to start anyway. */
export const BOOT_GUARD_GRACE_MS = 1000;

interface Copy {
  /** [title, text] when offline. */
  o: [string, string];
  /** [title, text] when online but slow. */
  s: [string, string];
  retry: string;
  home: string;
}

/** Same Spanish register as the catalogs: Argentine "vos" (tests/i18n-voseo.test.ts rules apply). */
export const BOOT_GUARD_COPY: Record<'en' | 'es', Copy> = {
  en: {
    o: ['No connection', 'This page is not available offline because it was not opened before.'],
    s: ['This is taking longer than usual', 'The page has not finished loading. Check your connection and try again.'],
    retry: 'Try again',
    home: 'Back to home',
  },
  es: {
    o: ['Sin conexión', 'Esta página no está disponible sin conexión porque no la abriste antes.'],
    s: ['Esto está tardando más de lo habitual', 'La página todavía no terminó de cargar. Revisá tu conexión y volvé a intentar.'],
    retry: 'Reintentar',
    home: 'Volver al inicio',
  },
};

/** The inline script body (an IIFE, ES5 syntax, no `</script>` and no `<!--` inside). */
export function bootGuardScript(opts: { spanish?: boolean } = {}): string {
  const cfg = JSON.stringify({
    es: opts.spanish ?? true,
    m: BOOT_GUARD_COPY,
    slow: BOOT_GUARD_SLOW_MS,
    off: BOOT_GUARD_OFFLINE_MS,
    grace: BOOT_GUARD_GRACE_MS,
  });
  // Terse on purpose: these bytes ship inside three precached pages (see the file header). One statement per line.
  return `(function(){
var C=${cfg},d=document,w=window,n=navigator,g,u,o;
function L(){
var a=[],i,b;
try{a=[w.localStorage.getItem('travelmap.locale'),w.localStorage.getItem('travelmap.locale.claim')]}catch(e){}
a=a.concat([].slice.call(n.languages||[n.language]));
if(C.es)for(i=0;i<a.length;i++){b=String(a[i]).trim().toLowerCase().split(/[-_]/)[0];if(b=='en'||b=='es')return b}
return'en'}
function R(){return d.body&&d.body.classList.contains('ready')}
function X(){return n.onLine===false}
function E(t,c,x){t=d.createElement(t);if(c)t.className=c;if(x)t.textContent=x;return t}
function K(){
if(o)o.disconnect();
if(g)g.remove();
g=o=0;
var m=d.getElementById('main-content');if(m)m.removeAttribute('data-boot-guard')}
function S(){
var m=d.getElementById('main-content');
if(g||R()||!m||!d.body)return;
var l=L(),k=C.m[l],f=X(),v=f?k.o:k.s,h,a,r,x;
if(!d.getElementById('boot-guard-css')){
x=E('style');x.id='boot-guard-css';
x.textContent='#boot-guard{max-width:36rem;margin:24px auto;padding:24px 20px;text-align:center;color:var(--jp-text,#1d1d1f)}'+
'html[data-theme=dark] #boot-guard{color:var(--jp-text,#f5f5f7)}'+
'#boot-guard div+div{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}'+
':where(#boot-guard) :is(button,a){display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;padding:0 16px;border-radius:0;font:inherit;color:inherit}'+
'main[data-boot-guard]>:not(#boot-guard){display:none}';
d.head.appendChild(x)}
g=E('section','page-card auth-unavailable');g.id='boot-guard';g.lang=l;
x=E('div');x.setAttribute('role',f?'alert':'status');
if(f){h=E('h1',0,v[0]);h.tabIndex=-1}else{h=E('p');h.appendChild(E('strong',0,v[0]))}
x.appendChild(h);x.appendChild(E('p','auth-unavailable-body',v[1]));
a=E('div','auth-unavailable-actions');
r=E('button','btn btn-primary',k.retry);r.type='button';r.id='boot-guard-retry';
r.onclick=function(){w.location.reload()};
h=E('a','btn btn-secondary',k.home);h.id='boot-guard-home';h.href='index.html';
a.appendChild(r);a.appendChild(h);g.appendChild(x);g.appendChild(a);
if(f)m.setAttribute('data-boot-guard','');
m.insertBefore(g,m.firstChild);
if(f)try{x.firstChild.focus({preventScroll:true})}catch(e){}
if(w.MutationObserver){o=new MutationObserver(function(){if(R())K()});o.observe(d.body,{attributes:true,attributeFilter:['class']})}}
function F(){u=1;if(!R())S()}
d.addEventListener('DOMContentLoaded',function(){if(u)F()});
w.addEventListener('error',function(e){
var t=e.target&&e.target.tagName;
if((t=='SCRIPT'||t=='LINK')&&X())setTimeout(F,C.grace)},true);
setTimeout(function(){if(X())F()},C.off);
setTimeout(F,C.slow);
})();`;
}

export function bootGuardPlugin(): Plugin {
  let spanish = true;
  return {
    name: 'boot-guard',
    configResolved(config) {
      // Same switch as src/i18n/locale.ts SPANISH_ENABLED.
      spanish = (config.env as Record<string, string | undefined>)['VITE_SPANISH_UI'] !== 'false';
    },
    transformIndexHtml: {
      handler(_html, ctx) {
        const name = (ctx.filename ?? ctx.path).split(/[\\/]/).pop()?.split('?')[0] ?? '';
        if (!BOOT_GUARD_PAGES.includes(name)) return undefined;
        return [{ tag: 'script', children: bootGuardScript({ spanish }), injectTo: 'head' }];
      },
    },
  };
}
