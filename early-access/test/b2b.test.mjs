import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { grantStatement } from '../scripts/record-access-grant.mjs';
import { createWorker } from '../src/worker.mjs';
import { hashToken } from '../src/b2b-notifications.mjs';

const origin = 'https://kubernautic.com';
const url = 'https://intake.example.test';
const endpoint = '/v1.1/early-access';
const valid = { email: 'alex@company.example', audience: 'developer', company: 'Example GmbH', locale: 'en', turnstileToken: 'siteverify-fixture' };
const challenge = { success: true, hostname: 'kubernautic.com', action: 'early_access' };
let runtime, DB, legacyBefore, legacyAfter;
const one = (sql, ...args) => DB.prepare(sql).bind(...args).first();
const run = (sql, ...args) => DB.prepare(sql).bind(...args).run();
const get = (table, email) => one(`SELECT * FROM ${table} WHERE email = ?`, email);
const job = (id, kind, generation = kind === 'verify' ? 1 : 0) => one(
  'SELECT * FROM early_access_email_jobs WHERE request_id = ? AND kind = ? AND generation = ?', id, kind, generation,
);
const link = (message) => new URL(message.text.match(/https?:\/\/[^\s]+\/verify\/#\S+/)[0]);
const tokenFrom = (message) => link(message).hash.slice(1);

before(async () => {
  runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: 'export default { fetch: () => new Response() };',
    compatibilityDate: '2026-07-30', d1Databases: { DB: 'b2b-test' },
  }));
  ({ DB } = await runtime.getBindings());
  const migration = async (file) => readFile(new URL('../migrations/' + file, import.meta.url), 'utf8');
  const v1 = await migration('0001_requests.sql');
  await DB.batch(v1.split(';').filter((s) => s.trim()).map((s) => DB.prepare(s)));
  await run(`INSERT INTO early_access_requests (id, email, audience, status, marketing_consent,
    marketing_consented_at, marketing_consent_version, notification_attempts, notification_sent_at)
    VALUES ('legacy-test', 'legacy@company.example', 'developer', 'reviewed', 1,
    '2026-07-01T12:00:00Z', 'early-access-marketing-en-v1', 2, '2026-07-01T12:00:00Z')`);
  legacyBefore = await get('early_access_requests', 'legacy@company.example');
  const v2 = await migration('0002_b2b.sql');
  // Trigger bodies contain semicolons. Treat each CREATE TRIGGER ... END; as one statement.
  const statements = v2.trim().split(/\n\n+/).flatMap((block) =>
    block.startsWith('CREATE TRIGGER') ? [block] : block.split(';').filter((s) => s.trim()));
  await DB.batch(statements.map((s) => DB.prepare(s)));
  const quota = await migration('0003_email_quota_gate.sql');
  await DB.batch(quota.split(';').filter((stmt) => stmt.trim()).map((stmt) => DB.prepare(stmt)));
  legacyAfter = await get('early_access_requests', 'legacy@company.example');
});
after(async () => { await runtime?.dispose(); });

let sequence = 0;
async function fixture(t, options = {}) {
  await DB.batch(['early_access_drafts', 'early_access_email_jobs', 'early_access_email_budget']
    .map((table) => DB.prepare(`DELETE FROM ${table}`)));
  await run('UPDATE early_access_email_quota_gate SET next_probe_at = 0, backoff_seconds = 0, probe_claim = NULL WHERE id = 1');
  const email = `b2b-${++sequence}@customco.example`;
  const messages = [];
  let seconds = Math.floor(Date.now() / 1000);
  const background = [];
  const send = async (message) => {
    messages.push(message);
    if (options.send) return options.send(message);
    return { messageId: String(messages.length) };
  };
  const env = {
    DB, ALLOWED_ORIGIN: origin, APP_ENV: 'production', TURNSTILE_HOSTNAME: 'kubernautic.com',
    TURNSTILE_SECRET_KEY: 'siteverify-local-fixture', INTAKE_MODE: 'b2b', B2B_SCHEMA_READY: 'true',
    B2B_VERIFY_ENABLED: 'true', B2B_SEND_ENABLED: 'true',
    REGISTRATION_LIMIT: { limit: async () => ({ success: true }) },
    NOTIFY_APPLICANT: { send }, NOTIFY_OPS: { send }, NOTIFY_TO: 'operator@example.invalid',
    ...options.env,
  };
  const worker = createWorker(async () => Response.json(options.challenge ?? challenge), () => seconds);
  const call = (path, body, method = 'POST') => worker.fetch(new Request(url + path, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  }), env, { waitUntil: (promise) => background.push(promise) });
  const flush = async () => { await Promise.all(background.splice(0)); };
  t.after(flush);
  return {
    email, messages, env, flush, call, clock: () => seconds, tick: (delta) => { seconds += delta; },
    submit: (overrides = {}) => call(endpoint, { ...valid, email, ...overrides }),
    resend: (locale = 'en') => call(endpoint + '/resend', { email, locale, turnstileToken: 'stub' }),
    verify: (token) => call(endpoint + '/verify', { token }),
    cron: () => worker.scheduled({}, env),
    draft: () => get('early_access_drafts', email),
    request: () => get('early_access_requests', email),
  };
}

test('migration preserves historical review, consent and notification fields', () => {
  for (const [key, value] of Object.entries(legacyBefore)) assert.equal(legacyAfter[key], value, key);
  assert.equal(legacyAfter.intake_version, 1);
  assert.equal(legacyAfter.email_verified_at, null);
  assert.equal(legacyAfter.access_granted_at, null);
});

test('rejects consumer and disposable domains, accepts exact-match lookalikes and custom business domains', async (t) => {
  const f = await fixture(t);
  for (const email of ['alex@gmail.com', 'X@OUTLOOK.COM', 'alex@mailinator.com', 'test@yopmail.com']) {
    const response = await f.submit({ email });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'business_email_required' });
  }
  for (const email of [f.email, 'alex@gmail.com.example', 'alex@independent-engineer.example']) {
    assert.equal((await f.submit({ email })).status, 202);
    assert.ok(await get('early_access_drafts', email));
  }
  await f.flush();
  assert.equal(f.messages.length, 3);
});

test('requires email, role, company and locale and rejects consent or injected fields', async (t) => {
  const f = await fixture(t);
  for (const patch of [{ email: '' }, { company: ' ' }, { company: 'a\nb' }, { company: 'a'.repeat(121) },
    { audience: 'missing' }, { locale: 'fr' }, { turnstileToken: '' }, { marketingConsent: true }]) {
    assert.equal((await f.submit(patch)).status, 400);
  }
  assert.equal(await f.draft(), null);
  assert.equal(f.messages.length, 0);
});

test('Turnstile failure and per-client throttling create no draft or job', async (t) => {
  const f = await fixture(t, { challenge: { ...challenge, action: 'wrong' } });
  assert.equal((await f.submit()).status, 400);
  f.env.REGISTRATION_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await f.submit()).status, 429);
  assert.equal(await f.draft(), null);
  assert.equal(f.messages.length, 0);
});

test('durable verification is dispatched immediately without waiting for provider; cron cannot double-claim', async (t) => {
  let entered, finish;
  const sending = new Promise((resolve) => { entered = resolve; });
  const outcome = new Promise((resolve) => { finish = resolve; });
  const f = await fixture(t, { send: () => { entered(); return outcome; } });
  try {
    assert.equal((await f.submit()).status, 202);
    await sending;
    const draft = await f.draft();
    assert.equal((await job(draft.id, 'verify')).state, 'sending');
    assert.equal(await f.request(), null);
    await Promise.all([f.cron(), f.cron(), f.submit({ company: 'Changed' })]);
    assert.equal(f.messages.length, 1);
    assert.equal((await f.draft()).company, valid.company);
    assert.equal(draft.token_hash, await hashToken(tokenFrom(f.messages[0])));
    assert.ok(!JSON.stringify(draft).includes(tokenFrom(f.messages[0])));
    assert.equal(link(f.messages[0]).search, '');
    assert.equal(link(f.messages[0]).origin, origin);
    assert.equal(draft.token_expires_at - f.clock(), 86400);
    finish({ messageId: 'immediate' });
    await f.flush();
    assert.equal((await job(draft.id, 'verify')).state, 'accepted');
  } finally {
    finish({ messageId: 'immediate' });
  }
});

test('inert GET, invalid hash, concurrent consumption and replay produce exactly one request and two jobs', async (t) => {
  const f = await fixture(t);
  await f.submit(); await f.flush();
  const token = tokenFrom(f.messages[0]);
  assert.equal((await f.call(endpoint + '/verify', null, 'GET')).status, 405);
  assert.equal((await f.verify('A'.repeat(43))).status, 400);
  assert.equal((await f.verify('invalid')).status, 400);
  const statuses = await Promise.all([f.verify(token), f.verify(token)]);
  assert.deepEqual(statuses.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await f.verify(token)).status, 400);
  assert.equal(await f.draft(), null);
  const item = await f.request();
  assert.equal(item.intake_version, 2);
  assert.equal(item.email_verified_at, f.clock());
  assert.equal(item.status, 'pending');
  assert.equal(item.marketing_consent, 0);
  await Promise.all([f.cron(), f.cron()]);
  assert.equal(f.messages.length, 3);
  assert.deepEqual(f.messages[1].to, 'operator@example.invalid');
  for (const field of [f.email, valid.company, valid.audience, item.id]) assert.ok(f.messages[1].text.includes(field));
  assert.doesNotMatch(f.messages[1].text, /consent/i);
  assert.match(f.messages[2].subject, /pending approval/);
  assert.equal((await job(item.id, 'operator')).attempts, 1);
  await f.submit(); await f.resend(); await f.flush();
  assert.equal(f.messages.length, 3);
});

test('resend rotates once per cooldown, enforces a rolling limit and uses generic receipts', async (t) => {
  const f = await fixture(t);
  const unknown = await f.call(endpoint + '/resend', { email: 'unknown@customco.example', locale: 'en', turnstileToken: 'x' });
  assert.deepEqual(await unknown.json(), { code: 'received' });
  await f.submit(); await f.flush();
  const first = tokenFrom(f.messages[0]);
  await f.resend(); await f.flush();
  assert.equal(f.messages.length, 1);
  f.tick(900);
  await Promise.all([f.resend('de'), f.resend('de')]); await f.flush();
  assert.equal(f.messages.length, 2);
  assert.equal(link(f.messages[1]).pathname, '/de/early-access/verify/');
  assert.equal((await f.verify(first)).status, 400);
  f.tick(900);
  await f.resend(); await f.flush();
  assert.equal(f.messages.length, 3);
  f.tick(900);
  assert.deepEqual(await (await f.resend()).json(), { code: 'received' });
  await f.flush();
  assert.equal(f.messages.length, 3);
});

test('exact expiry rejects the link and cron clears the digest and later deletes the draft and jobs', async (t) => {
  const f = await fixture(t);
  await f.submit(); await f.flush();
  const id = (await f.draft()).id;
  f.tick(86400);
  assert.equal((await f.verify(tokenFrom(f.messages[0]))).status, 400);
  await f.cron();
  assert.equal((await f.draft()).token_hash, null);
  f.tick(6 * 86400);
  await f.cron();
  assert.equal(await f.draft(), null);
  assert.equal(await job(id, 'verify'), null);
});

test('a queued verification with one hour left in draft retention is cancelled instead of sent', async (t) => {
  const f = await fixture(t, { env: { APPLICANT_DAILY_LIMIT: '0' } });
  assert.equal((await f.submit()).status, 202);
  await f.flush();
  const original = await f.draft();
  assert.equal((await job(original.id, 'verify')).state, 'queued');
  f.tick(7 * 86400 - 3600);
  f.env.APPLICANT_DAILY_LIMIT = '75';
  await f.cron();
  assert.equal(f.messages.length, 0);
  assert.equal((await f.draft()).token_hash, null);
  const closed = await job(original.id, 'verify');
  assert.equal(closed.state, 'cancelled');
  assert.equal(closed.error_code, 'verification_window_closed');
  assert.equal(closed.attempts, 0);
  assert.deepEqual(await (await f.resend()).json(), { code: 'received' });
  assert.equal((await f.draft()).generation, 1);

  f.tick(3600);
  assert.equal((await f.submit()).status, 202);
  await f.flush();
  const fresh = await f.draft();
  assert.notEqual(fresh.id, original.id);
  assert.equal(await job(original.id, 'verify'), null);
  assert.equal(f.messages.length, 1);
  assert.equal((await f.verify(tokenFrom(f.messages[0]))).status, 200);
});

test('a resend at day six advertises an absolute expiry and can be consumed once up to the deadline', async (t) => {
  const f = await fixture(t);
  await f.submit(); await f.flush();
  const original = await f.draft();
  f.tick(6 * 86400);
  assert.equal((await f.resend('de')).status, 202);
  await f.flush();
  const final = await f.draft();
  assert.equal(final.generation, 2);
  assert.equal(final.token_expires_at, original.created_at + 7 * 86400);
  assert.match(f.messages[1].text, /UTC gültig/);
  const expectedTime = new Intl.DateTimeFormat('de', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC',
  }).format(final.token_expires_at * 1000);
  assert.ok(f.messages[1].text.includes(expectedTime));
  f.tick(1);
  await f.resend(); await f.flush();
  assert.equal((await f.draft()).generation, 2);
  f.tick(86400 - 2);
  const token = tokenFrom(f.messages[1]);
  assert.equal((await f.verify(token)).status, 200);
  assert.equal((await f.verify(token)).status, 400);
});

test('a resend queued at day six cannot issue a token when dispatch is delayed past that boundary', async (t) => {
  const f = await fixture(t);
  await f.submit(); await f.flush();
  const id = (await f.draft()).id;
  f.tick(6 * 86400);
  f.env.APPLICANT_DAILY_LIMIT = '0';
  await f.resend(); await f.flush();
  assert.equal((await job(id, 'verify', 2)).state, 'queued');
  f.tick(1);
  f.env.APPLICANT_DAILY_LIMIT = '75';
  await f.cron();
  assert.equal(f.messages.length, 1);
  assert.equal((await f.draft()).token_hash, null);
  assert.equal((await job(id, 'verify', 2)).state, 'cancelled');
  f.tick(86400 - 1);
  await f.cron();
  assert.equal(await f.draft(), null);
  assert.equal(await job(id, 'verify', 2), null);
});

test('confirmed provider daily-quota rejection retains the job and retries after both gates allow it', async (t) => {
  let calls = 0;
  const f = await fixture(t, { send: () => {
    if (++calls === 1) throw Object.assign(new Error('quota fixture'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
    return { messageId: 'provider-recovery' };
  } });
  assert.equal((await f.submit()).status, 202);
  await f.flush();
  const rejected = await f.draft();
  const first = await job(rejected.id, 'verify');
  assert.equal(first.state, 'queued');
  assert.equal(first.error_code, 'E_DAILY_LIMIT_EXCEEDED');
  assert.equal(first.claim, null);
  assert.equal(first.next_at - f.clock(), 3600);
  f.tick(3599);
  await f.cron();
  assert.equal(calls, 1);

  f.tick(1);
  f.env.APPLICANT_DAILY_LIMIT = '0';
  await f.cron();
  assert.equal(calls, 1);
  f.env.APPLICANT_DAILY_LIMIT = '75';
  await Promise.all([f.cron(), f.cron()]);
  const recovered = await job(rejected.id, 'verify');
  assert.equal(calls, 2);
  assert.equal(recovered.attempts, 2);
  assert.equal(recovered.state, 'accepted');
  assert.equal((await one('SELECT next_probe_at FROM early_access_email_quota_gate')).next_probe_at, 0);
  assert.equal((await f.verify(tokenFrom(f.messages[0]))).status, 400);
  assert.equal((await f.verify(tokenFrom(f.messages[1]))).status, 200);
});

test('persistent provider exhaustion allows a single shared probe per window and caps backoff at one day', async (t) => {
  const f = await fixture(t, { send: () => {
    throw Object.assign(new Error('quota fixture'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
  } });
  await f.submit(); await f.flush();
  for (const other of ['two@company.example', 'three@company.example']) {
    await f.submit({ email: other }); await f.flush();
  }
  assert.equal(f.messages.length, 1);
  for (const [index, hours] of [1, 2, 4, 8, 16, 24, 24].entries()) {
    const gate = await one('SELECT * FROM early_access_email_quota_gate WHERE id = 1');
    assert.equal(gate.backoff_seconds, hours * 3600);
    assert.equal(gate.next_probe_at - f.clock(), hours * 3600);
    f.tick(hours * 3600 - 1);
    await f.cron();
    assert.equal(f.messages.length, index + 1);
    f.tick(1);
    await Promise.all([f.cron(), f.cron()]);
    assert.equal(f.messages.length, index + 2);
  }
  const state = await one("SELECT COUNT(*) AS count FROM early_access_email_jobs WHERE kind = 'verify' AND state = 'queued'");
  assert.equal(state.count, 3);
});

test('an ambiguous quota probe is never replayed and cannot reopen the applicant gate', async (t) => {
  let calls = 0;
  const f = await fixture(t, { send: () => {
    if (++calls === 1) throw Object.assign(new Error('quota fixture'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
    if (calls === 2) throw new Error('simulated disconnect');
    return { messageId: 'later-independent-job' };
  } });
  await f.submit(); await f.flush();
  f.tick(3600);
  await f.cron();
  const rejected = await f.draft();
  assert.equal((await job(rejected.id, 'verify')).state, 'ambiguous');
  await f.submit({ email: 'waiting@company.example' }); await f.flush();
  await f.cron();
  assert.equal(calls, 2);
  f.tick(3600);
  await f.cron();
  assert.equal(calls, 3);
  assert.equal(f.messages[2].to, 'waiting@company.example');
  assert.equal((await job(rejected.id, 'verify')).attempts, 2);
  assert.equal((await job(rejected.id, 'verify')).state, 'ambiguous');
});

test('retry is bounded and rotates the hash only after an explicit transient rejection', async (t) => {
  let attempts = 0;
  const f = await fixture(t, { send: () => {
    if (++attempts === 1) throw Object.assign(new Error('fixture'), { code: 'E_RATE_LIMIT_EXCEEDED' });
    return { messageId: 'retry' };
  } });
  await f.submit(); await f.flush();
  const draft = await f.draft();
  assert.equal((await job(draft.id, 'verify')).state, 'queued');
  assert.equal((await job(draft.id, 'verify')).error_code, 'E_RATE_LIMIT_EXCEEDED');
  await f.cron();
  assert.equal(attempts, 1);
  f.tick(300);
  await f.cron();
  assert.equal((await job(draft.id, 'verify')).state, 'accepted');
  assert.notEqual((await f.draft()).token_hash, draft.token_hash);
  assert.equal((await f.verify(tokenFrom(f.messages[0]))).status, 400);
  assert.equal((await f.verify(tokenFrom(f.messages[1]))).status, 200);
});

test('known terminal rejection and ambiguous delivery are never automatically replayed', async (t) => {
  let calls = 0;
  const f = await fixture(t, { send: () => {
    if (++calls === 1) throw Object.assign(new Error('fixture'), { code: 'E_RECIPIENT_SUPPRESSED' });
    throw new Error('simulated disconnect');
  } });
  await f.submit(); await f.flush();
  const id = (await f.draft()).id;
  assert.equal((await job(id, 'verify')).state, 'failed');
  f.tick(900);
  await f.resend(); await f.flush();
  assert.equal((await job(id, 'verify', 2)).state, 'ambiguous');
  assert.equal((await job(id, 'verify', 2)).error_code, 'provider_outcome_unknown');
  f.tick(1200);
  await f.cron();
  assert.equal(calls, 2);
  assert.equal((await f.verify(tokenFrom(f.messages[1]))).status, 200);
});

test('expired dispatch lease is ambiguous and a late provider response is fenced', async (t) => {
  let enter, finish;
  const sending = new Promise((resolve) => { enter = resolve; });
  const delivery = new Promise((resolve) => { finish = resolve; });
  const f = await fixture(t, { send: () => { enter(); return delivery; } });
  try {
    await f.submit(); await sending;
    const { id } = await f.draft();
    f.tick(121);
    await f.cron();
    finish({ messageId: 'late' }); await f.flush();
    assert.equal((await job(id, 'verify')).state, 'ambiguous');
    assert.equal(f.messages.length, 1);
  } finally {
    finish({ messageId: 'late' });
  }
});

test('atomic daily quota queues saturated registrations and resumes them next UTC day', async (t) => {
  const f = await fixture(t, { env: { APPLICANT_DAILY_LIMIT: '1' } });
  const other = 'queued@other.example';
  await Promise.all([f.submit(), f.submit({ email: other })]);
  await f.flush();
  assert.equal(f.messages.length, 1);
  const rows = [await f.draft(), await get('early_access_drafts', other)];
  const states = await Promise.all(rows.map(async ({ id }) => (await job(id, 'verify')).state));
  assert.deepEqual(states.sort(), ['accepted', 'queued']);
  await f.cron();
  assert.equal(f.messages.length, 1);
  f.tick(86400);
  await f.cron();
  assert.equal(f.messages.length, 2);
});

test('monthly applicant budget preserves queued jobs and verified operator delivery', async (t) => {
  const f = await fixture(t, { env: { APPLICANT_MONTHLY_LIMIT: '1' } });
  await f.submit(); await f.flush();
  assert.equal((await f.verify(tokenFrom(f.messages[0]))).status, 200);
  const item = await f.request();
  await f.cron();
  assert.equal(f.messages.length, 2);
  assert.equal((await job(item.id, 'operator')).state, 'accepted');
  assert.equal((await job(item.id, 'pending')).state, 'queued');
  const next = new Date(f.clock() * 1000);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  next.setUTCHours(0, 0, 0, 0);
  f.tick(next.getTime() / 1000 - f.clock());
  await f.cron();
  assert.equal((await job(item.id, 'pending')).state, 'accepted');
});

test('legacy v1 writes close at cutover and legacy notification recovery ignores verified rows', async (t) => {
  const f = await fixture(t);
  const v1 = { ...valid, email: 'legacy-write@company.example', marketingConsent: false };
  assert.equal((await f.call('/v1/early-access', v1)).status, 410);
  assert.equal((await f.submit({ email: legacyBefore.email })).status, 202);
  assert.equal(await get('early_access_drafts', legacyBefore.email), null);
  await f.submit(); await f.flush(); await f.verify(tokenFrom(f.messages[0]));
  const item = await f.request();
  f.env.INTAKE_MODE = 'legacy';
  assert.equal((await f.call('/v1/early-access', v1)).status, 202);
  assert.equal((await get('early_access_requests', v1.email)).intake_version, 1);
  f.env.INTAKE_MODE = 'closed'; f.env.B2B_SEND_ENABLED = 'false'; f.env.B2B_VERIFY_ENABLED = 'false';
  f.env.NOTIFY_PROVIDER = 'cloudflare';
  await f.cron();
  assert.equal(f.messages.length, 2);
  assert.equal(f.messages[1].text, (await get('early_access_requests', v1.email)).id);
  assert.equal((await f.request()).notification_attempts, 0);
  assert.equal((await job(item.id, 'pending')).state, 'queued');
  assert.equal((await f.call('/v1/early-access', v1)).status, 410);
  assert.equal((await f.submit()).status, 503);
  assert.equal((await f.resend()).status, 503);
  assert.equal((await f.verify('A'.repeat(43))).status, 503);
});

test('approval requires verified request and explicit grant evidence; deletion removes all related jobs', async (t) => {
  const f = await fixture(t);
  await f.submit({ locale: 'de' }); await f.flush();
  assert.equal(await one(grantStatement((await f.draft()).id, 'operator-1', 'ACCESS/TICKET-10')), null);
  const legacyId = crypto.randomUUID();
  await run("INSERT INTO early_access_requests (id, email, audience, marketing_consent) VALUES (?, ?, 'developer', 0)",
    legacyId, 'manual-legacy@company.example');
  assert.equal(await one(grantStatement(legacyId, 'operator-1', 'ACCESS/TICKET-10')), null);
  await f.verify(tokenFrom(f.messages[0]));
  const item = await f.request();
  await run("UPDATE early_access_requests SET status = 'approved' WHERE id = ?", item.id);
  assert.equal(await job(item.id, 'approval'), null);
  await f.cron();
  assert.ok(f.messages.every((message) => !message.text.includes('https://portal.kubernautic.com')));
  assert.throws(() => grantStatement(item.id, "x'; DROP", 'TICKET-10'));
  const sql = grantStatement(item.id, 'operator-1', 'ACCESS/TICKET-10');
  assert.ok(await one(sql));
  assert.equal(await one(sql), null);
  await f.cron();
  const approvals = f.messages.filter((message) => message.text.includes('https://portal.kubernautic.com'));
  assert.equal(approvals.length, 1);
  assert.match(approvals[0].text, /Einmalcode/);
  assert.equal((await f.request()).access_grant_ref, 'ACCESS/TICKET-10');
  await run('DELETE FROM early_access_requests WHERE id = ?', item.id);
  assert.equal((await one('SELECT COUNT(*) AS n FROM early_access_email_jobs WHERE request_id = ?', item.id)).n, 0);
});
