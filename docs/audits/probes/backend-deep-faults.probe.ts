/** Audit probes: real app, RSA JWT verifier, migrated Postgres; JWKS/mail network simulated. */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildTree, client, createSigner, createTestDatabase, dropTestDatabase, installFakeNetwork, makeEnv, makeUser, sql, waitForLockWaiters, type Req, type Signer, type FakeNetwork } from '../../../backend/tests/adversarial/harness';

let db: string, req: Req, signer: Signer, net: FakeNetwork;
beforeAll(async () => {
  signer = await createSigner(); net = installFakeNetwork([signer]);
  db = await createTestDatabase('auditdeep'); req = client(makeEnv(db,{ENVIRONMENT:'development',REQUIRE_VERIFIED_EMAIL:'true'}));
});
afterAll(async () => { if (db) await dropTestDatabase(db); });

it('AUDIT evidence: retry after committed response ignored duplicates the same idempotency key', async () => {
  const user = await makeUser(signer);
  const opts = {token:user.token,body:{name:'lost-response'},headers:{'Idempotency-Key':'audit-lost-response'}};
  const first = await req('POST','/api/trips',opts);
  const retry = await req('POST','/api/trips',opts);
  expect([first.status,retry.status]).toEqual([201,201]);
  expect(first.body.data.id).not.toBe(retry.body.data.id);
  console.log('AUDIT retry',JSON.stringify({statuses:[first.status,retry.status],distinctIds:first.body.data.id!==retry.body.data.id}));
});

it('AUDIT evidence: insert between reorder validation and update produces duplicate positions', async () => {
  const user = await makeUser(signer); const t = await buildTree(req,user.token,3);
  const locker = new pg.Client({connectionString:db}); await locker.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM activities WHERE day_id=$1 FOR UPDATE',[t.dayId]);
    const pending = req('POST',`${t.base}/activities/reorder`,{token:user.token,body:{ordered_ids:[...t.actIds].reverse()}});
    await waitForLockWaiters(db,1);
    const inserted = await req('POST',`${t.base}/activities`,{token:user.token,body:{name:'concurrent-new',order_index:0}});
    await locker.query('COMMIT');
    const reordered = await pending;
    const rows = await sql(db,'SELECT id,order_index FROM activities WHERE day_id=$1 ORDER BY order_index,id',[t.dayId]);
    expect(inserted.status).toBe(201); expect(reordered.status).toBe(200);
    expect(rows.map(r=>r.order_index)).toEqual([0,0,1,2]);
    console.log('AUDIT reorder-insert',JSON.stringify({insertStatus:inserted.status,reorderStatus:reordered.status,positions:rows.map(r=>r.order_index),returnedCount:reordered.body.data.length,storedCount:rows.length}));
  } finally { await locker.query('ROLLBACK'); await locker.end(); }
});

it('AUDIT evidence: code issued to address A verifies address B for same subject', async () => {
  const a = await makeUser(signer,{email_verified:false});
  const b = await makeUser(signer,{sub:a.sub,email:'new-address@example.test',email_verified:false});
  const issued = await req('POST','/api/auth/email-verify/request',{token:a.token});
  expect(issued.status).toBe(201); const code = net.lastCodeFor(a.email); expect(code).toBeTruthy();
  const confirmed = await req('POST','/api/auth/email-verify/confirm',{token:b.token,body:{code}});
  const me = await req('GET','/api/users/me',{token:b.token});
  expect(confirmed.status).toBe(200); expect(me.body.data.email).toBe(b.email); expect(me.body.data.email_verified).toBe(true);
  console.log('AUDIT OTP-address-binding',JSON.stringify({issued:issued.status,confirmed:confirmed.status,emailIsB:me.body.data.email===b.email,verified:me.body.data.email_verified}));
});

it('AUDIT evidence: older still-valid access token rolls stored email back', async () => {
  const now=Math.floor(Date.now()/1000);
  const old=await makeUser(signer,{iat:now-120,email:'old-profile@example.test'});
  const fresh=await makeUser(signer,{sub:old.sub,iat:now,email:'fresh-profile@example.test'});
  await req('GET','/api/users/me',{token:old.token});
  const changed=await req('GET','/api/users/me',{token:fresh.token});
  const reverted=await req('GET','/api/users/me',{token:old.token});
  expect(changed.body.data.email).toBe(fresh.email); expect(reverted.body.data.email).toBe(old.email);
  console.log('AUDIT profile-rollback',JSON.stringify({statuses:[changed.status,reverted.status],rolledBack:reverted.body.data.email===old.email}));
});

it('AUDIT control: typo in verified-email config remains fail-closed on real route',async()=>{
  const user=await makeUser(signer,{email_verified:false});
  const strict=client(makeEnv(db,{REQUIRE_VERIFIED_EMAIL:'flase'}));
  const r=await strict('POST','/api/trips',{token:user.token,body:{name:'must-not-create'}});
  expect(r.status).toBe(403); expect(r.body.code).toBe('email_not_verified');
});

it('AUDIT control: private slug unavailable; publishing exposes notes but excludes owner id',async()=>{
  const user=await makeUser(signer);const t=await buildTree(req,user.token,1);
  const owner=await req('GET',`/api/trips/${t.tripId}`,{token:user.token});
  const slug=owner.body.data.public_slug;
  const privateRes=await req('GET',`/api/public/trips/${slug}`);
  expect(privateRes.status).toBe(404);
  await req('PATCH',`${t.base}/activities/${t.actIds[0]}`,{token:user.token,body:{notes:'AUDIT-PRIVATE-NOTE',maps_url:'https://example.test/?booking=secret'}});
  await req('PATCH',`/api/trips/${t.tripId}`,{token:user.token,body:{is_public:true}});
  const shared=await req('GET',`/api/public/trips/${slug}`);
  expect(shared.status).toBe(200);expect(shared.body.data.user_id).toBeUndefined();
  expect(shared.text).toContain('AUDIT-PRIVATE-NOTE');expect(shared.text).toContain('booking=secret');
  console.log('AUDIT public-projection',JSON.stringify({privateStatus:privateRes.status,publicStatus:shared.status,ownerExcluded:shared.body.data.user_id===undefined,notesExposed:true,urlQueryExposed:true}));
});

it('AUDIT control: injected failure partway through reorder rolls the whole SQL statement back',async()=>{
  const user=await makeUser(signer);const t=await buildTree(req,user.token,3);
  await sql(db,`CREATE FUNCTION audit_reject_reorder() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = ${t.actIds[1]} THEN RAISE EXCEPTION 'audit injected write failure'; END IF; RETURN NEW; END $$`);
  await sql(db,'CREATE TRIGGER audit_reorder_fault BEFORE UPDATE ON activities FOR EACH ROW EXECUTE FUNCTION audit_reject_reorder()');
  try {
    const r=await req('POST',`${t.base}/activities/reorder`,{token:user.token,body:{ordered_ids:[...t.actIds].reverse()}});
    expect(r.status).toBe(500);
    const rows=await sql(db,'SELECT id,order_index FROM activities WHERE day_id=$1 ORDER BY order_index',[t.dayId]);
    expect(rows.map(r=>r.id)).toEqual(t.actIds);expect(rows.map(r=>r.order_index)).toEqual([0,1,2]);
    console.log('AUDIT injected-reorder-failure',JSON.stringify({status:r.status,unchanged:true}));
  }finally{
    await sql(db,'DROP TRIGGER audit_reorder_fault ON activities');await sql(db,'DROP FUNCTION audit_reject_reorder()');
  }
});
