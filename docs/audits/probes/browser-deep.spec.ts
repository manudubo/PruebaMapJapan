// Audit observation probes, not security acceptance tests. Read browser-deep-validation.md.
import {test,expect} from '@playwright/test';
import {mockSessionIdp} from '../../../tests/e2e/fixtures/mockSessionIdp';
import {mockApi} from '../../../tests/e2e/fixtures/mockApi';
import {mockTrip} from '../../../tests/e2e/fixtures/mockTrip';
test.beforeEach(async({context})=>{await context.addCookies([{name:'pnk_session-user-1',value:'1',domain:'localhost',path:'/'}]);});
test('synthetic persisted pageshow clears a dead session',async({page,context})=>{
const idp=await mockSessionIdp(context,{alive:true});await mockApi(page);await page.goto('dashboard.html');await expect(page.locator('travel-nav').getByRole('button',{name:'Sign out'})).toBeVisible();idp.alive=false;
await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await expect(page.locator('#session-ended-notice')).toBeVisible();console.log('PERSISTED_EVENT refreshes',idp.refreshRequests);
});
test('delayed trip response after session end',async({page,context})=>{
const idp=await mockSessionIdp(context,{alive:true});await mockApi(page);let release:any;const hold=new Promise<void>(r=>release=r);let seen:any;const requested=new Promise<void>(r=>seen=r);
await page.route('**/api/trips',async route=>{seen();await hold;await route.fulfill({json:{success:true,data:[{...mockTrip,name:'PRIVATE_LATE_RESPONSE',destination_count:1,day_count:1,activity_count:1,route:[]}]}});});
await page.goto('dashboard.html');await requested;idp.alive=false;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await expect(page.locator('#session-ended-notice')).toBeVisible();release();await page.waitForTimeout(500);console.log('LATE_RESPONSE',JSON.stringify({visible:await page.getByText('PRIVATE_LATE_RESPONSE').isVisible(),body:(await page.locator('body').innerText()).slice(-700)}));
});
test('429 dashboard recovery and overflow stress',async({page,context})=>{
await mockSessionIdp(context,{alive:true});await mockApi(page);let calls=0;await page.route('**/api/trips',async route=>{calls++;await route.fulfill({status:429,headers:{'Retry-After':'2'},json:{success:false,error:'rate_limited',retryAfter:2}});});await page.goto('dashboard.html');await page.waitForTimeout(2500);console.log('RATE_LIMIT',JSON.stringify({calls,text:(await page.locator('body').innerText()).slice(-1100),buttons:await page.getByRole('button').allTextContents()}));
});
test('RTL unicode names mobile reflow',async({page,context})=>{
await mockSessionIdp(context,{alive:true});const name='رحلة_日本_👨‍👩‍👧‍👦_é_'.repeat(30);await mockApi(page,{trips:[{...mockTrip,name}],me:{name}});await page.setViewportSize({width:320,height:640});await page.goto('dashboard.html');await expect(page.getByText(name,{exact:true}).first()).toBeVisible();console.log('REFLOW',JSON.stringify(await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,lang:document.documentElement.lang,dir:document.documentElement.dir}))));
});
test('profile response arrives after session ended',async({page,context})=>{
const idp=await mockSessionIdp(context,{alive:true});await mockApi(page);let release:any;const hold=new Promise<void>(r=>release=r);let seen:any;const requested=new Promise<void>(r=>seen=r);await page.route('**/api/users/me',async route=>{seen();await hold;await route.fulfill({json:{success:true,data:{id:1,keycloak_id:'test-user-id',name:'PRIVATE_OLD_PROFILE',email:'old@example.invalid',preferences:{},email_verified:true}}});});await page.goto('dashboard.html');await requested;idp.alive=false;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await expect(page.locator('#session-ended-notice')).toBeVisible();release();await page.waitForTimeout(500);console.log('LATE_PROFILE',JSON.stringify({visible:await page.getByText('Hello, PRIVATE_OLD_PROFILE').isVisible(),text:(await page.locator('body').innerText()).slice(-1000)}));
});
test('429 retry button respects server budget observation',async({page,context})=>{
await mockSessionIdp(context,{alive:true});await mockApi(page);let calls=0;await page.route('**/api/trips',async route=>{calls++;await route.fulfill({status:429,headers:{'Retry-After':'30'},json:{success:false,error:'rate_limited',retryAfter:30}});});await page.goto('dashboard.html');await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();const started=Date.now();for(let i=0;i<3;i++){await page.getByRole('button',{name:'Try again',exact:true}).click();await expect.poll(()=>calls).toBe(i+2);}console.log('RATE_BURST',JSON.stringify({calls,retryBurstMs:Date.now()-started}));
});
test.describe('cold offline shell',()=>{
test.use({serviceWorkers:'allow'});
test('cold cache install and offline city navigation',async({page,context})=>{
test.setTimeout(35000);page.on('pageerror',e=>console.log('OFFLINE_ERROR',e.message));page.on('requestfailed',r=>console.log('OFFLINE_FAILED',r.url(),r.failure()?.errorText));
await mockSessionIdp(context,{alive:false});await page.route('https://**/*',route=>route.abort());await page.goto('index.html?home');await page.evaluate(()=>navigator.serviceWorker.ready);await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);const cache=await page.evaluate(async()=>{const names=await caches.keys();const urls=(await Promise.all(names.map(async n=>(await(await caches.open(n)).keys()).map(r=>r.url)))).flat();const key=urls.find(u=>u.includes('tripAdapter-')&&u.endsWith('.js'))!;const hit=await caches.match(key);const withOrigin=await caches.match(new Request(key,{headers:{Origin:location.origin}}));return{vary:hit?.headers.get('vary'),plainMatch:!!hit,originMatch:!!withOrigin,names,assets:urls.length,sensitive:urls.filter(u=>/\/api\/|\/token|\/auth\//.test(u))};});console.log('CACHE_BEFORE_OFFLINE',JSON.stringify(cache));await page.unrouteAll();await context.unrouteAll();await context.setOffline(true);await page.goto('tokyo.html');await expect(page.locator('#map')).toBeVisible();console.log('OFFLINE_COLD',JSON.stringify({...cache,mapVisible:true}));
});
});
