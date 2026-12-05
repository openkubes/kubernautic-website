import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createWorker } from '../src/worker.mjs';
import { notifyPending } from '../src/notifications.mjs';

const origin = 'https://kubernautic.com';
const endpoint = 'https://intake.example.test/v1/early-access';
const verified = { success: true, hostname: 'kubernautic.com', action: 'early_access' };
const sample = { email: 'alex@personal.example', audience: 'developer', locale: 'en', marketingConsent: false, turnstileToken: 'test-token' };
let runtime, DB, REGISTRATION_LIMIT;
let counter = 0;
const newIP = () => `192.0.2.${++counter}`;

before(async () => {
  runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'early-access-test',
    script: 'export default { fetch() { return new Response(null, {status: 404}); } };',
    modules: true,
    compatibilityDate: '2026-07-30',
    d1Databases: { DB: 'early-access-test' },
    ratelimits: { REGISTRATION_LIMIT: { namespace_id: '51803', simple: { limit: 5, period: 60 } } },
  }));
  ({ DB, REGISTRATION_LIMIT } = await runtime.getBindings());
  const migration = await readFile(new URL('../migrations/0001_requests.sql', import.meta.url), 'utf8');
  await DB.batch(migration.split(';').filter((stmt) => stmt.trim()).map((stmt) => DB.prepare(stmt)));
});

after(async () => { await runtime?.dispose(); });

function environment(overrides = {}) {
  return { DB, REGISTRATION_LIMIT, ALLOWED_ORIGIN: origin, APP_ENV: 'production',
    TURNSTILE_HOSTNAME: 'kubernautic.com', TURNSTILE_SECRET_KEY: 'siteverify-test-fixture', ...overrides };
}

function submit({ data = sample, body = JSON.stringify(data), method = 'POST', url = endpoint,
  headers = {}, env, outbound = async () => Response.json(verified), ip = newIP() } = {}) {
  const request = new Request(url, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...headers },
    body: method === 'POST' ? body : undefined,
  });
  return createWorker(outbound).fetch(request, environment(env));
}

const rowFor = (email) => DB.prepare('SELECT * FROM early_access_requests WHERE email = ?').bind(email).first();

test('valid request is persisted in D1 without an Access or notification side effect', async () => {
  let outboundCount = 0;
  const response = await submit({ data: { ...sample, email: '  Alex+Dev@Personal.Example  ' }, outbound: async (url, init) => {
    outboundCount++;
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.body.get('response'), 'test-token');
    assert.equal(init.body.has('remoteip'), false);
    return Response.json(verified);
  } });
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { code: 'received' });
  assert.equal(outboundCount, 1);
  const row = await rowFor('alex+dev@personal.example');
  assert.equal(row.status, 'pending');
  assert.equal(row.marketing_consent, 0);
  assert.equal(row.marketing_consented_at, null);
  assert.equal(row.marketing_consent_version, null);
  assert.equal(row.notification_sent_at, null);
  assert.equal(row.company, null);
  assert.equal(row.turnstileToken, undefined);
});

test('invalid input, oversized data, and malformed JSON fail before outbound verification', async () => {
  const outbound = async () => assert.fail('Unexpected outbound request');
  for (const data of [
    { ...sample, email: 'alex..test@personal.example' },
    { ...sample, email: 'invalid' },
    { ...sample, audience: 'unknown' },
    { ...sample, marketingConsent: 'true' },
    { ...sample, company: 'X'.repeat(121) },
    { ...sample, company: {} },
    { ...sample, turnstileToken: 'x'.repeat(2049) },
    { ...sample, status: 'approved' },
    [],
  ]) assert.equal((await submit({ data, outbound })).status, 400);
  assert.equal((await submit({ body: 'not JSON', outbound })).status, 400);
  assert.equal((await submit({ body: ' '.repeat(8193), outbound })).status, 400);
  assert.equal((await submit({ headers: { 'Content-Type': 'text/plain' }, outbound })).status, 415);
});

test('Turnstile requires success, expected production hostname and action', async () => {
  const email = 'challenge@personal.example';
  for (const verification of [
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { ...verified, action: 'other' },
    { ...verified, hostname: 'other.example' },
    { ...verified, hostname: 'example.com', action: undefined },
  ]) {
    const response = await submit({ data: { ...sample, email }, outbound: async () => Response.json(verification) });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'verification_failed');
  }
  const unavailable = await submit({ data: { ...sample, email }, outbound: async () => new Response(null, { status: 500 }) });
  assert.equal(unavailable.status, 503);
  assert.equal(await rowFor(email), null);
});

test('concurrent duplicate submissions return identical receipts and retain the original record', async () => {
  const email = 'repeat@personal.example';
  const original = await submit({ data: { ...sample, email } });
  const before = await rowFor(email);
  const repeats = await Promise.all([submit({ data: { ...sample, email: email.toUpperCase(), marketingConsent: true } }),
    submit({ data: { ...sample, email, company: 'New company' } })]);
  for (const response of repeats) {
    assert.equal(response.status, original.status);
    assert.deepEqual(await response.json(), { code: 'received' });
  }
  assert.deepEqual(await rowFor(email), before);
  assert.equal((await DB.prepare('SELECT COUNT(*) AS count FROM early_access_requests WHERE email = ?').bind(email).first()).count, 1);
});

test('consent is optional and an opt-in records only the presented language version and timestamp', async () => {
  const email = 'interested@enterprise.example';
  const response = await submit({ data: { ...sample, email, locale: 'de', audience: 'enterprise', company: ' Test AG ', marketingConsent: true } });
  assert.equal(response.status, 202);
  const row = await rowFor(email);
  assert.equal(row.company, 'Test AG');
  assert.equal(row.marketing_consent, 1);
  assert.equal(row.marketing_consent_version, 'early-access-marketing-de-v1');
  assert.ok(Number.isFinite(Date.parse(row.marketing_consented_at)));
  assert.equal(row.status, 'pending');
});

test('restricts CORS, methods and routes with no wildcard or credential sharing', async () => {
  const preflight = await submit({ method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'POST');
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  for (const value of ['https://unrelated.example', 'null', 'https://kubernautic.com.unrelated.example', '']) {
    const blocked = await submit({ headers: { Origin: value } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal((await submit({ method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } })).status, 403);
  assert.equal((await submit({ method: 'GET' })).status, 405);
  assert.equal((await submit({ url: 'https://intake.example.test/' })).status, 404);
});

test('native local rate-limit binding stops the sixth submission from a single client', async () => {
  const ip = newIP();
  let verifications = 0;
  const outbound = async () => { verifications++; return Response.json(verified); };
  for (let i = 0; i < 5; i++) assert.equal((await submit({ ip, outbound })).status, 202);
  const blocked = await submit({ ip, outbound });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('Retry-After'), '60');
  assert.equal(verifications, 5);
});

test('native notification retries through D1 and sends only the request ID to the configured mailbox', async () => {
  const email = 'notification-test@enterprise.example';
  assert.equal((await submit({ data: { ...sample, email } })).status, 202);
  const original = await rowFor(email);
  await DB.prepare('UPDATE early_access_requests SET notification_next_at = 3600 WHERE email <> ?').bind(email).run();
  let attempts = 0;
  const messages = [];
  const env = environment({
    NOTIFY_PROVIDER: 'cloudflare',
    NOTIFY_TO: 'operator@example.test',
    NOTIFY_OPS: {
      async send(message) {
        attempts++;
        messages.push(message);
        if (attempts === 1) throw new Error('Temporary sending failure');
        return { messageId: 'native-test-message' };
      },
    },
  });
  let clock = 60000;
  const now = () => clock;
  await notifyPending({ ...env, NOTIFY_PROVIDER: 'disabled' }, { now });
  await assert.rejects(notifyPending({ ...env, NOTIFY_OPS: undefined }, { now }), /binding is not configured/);
  assert.equal((await rowFor(email)).notification_attempts, 0);
  assert.equal(attempts, 0);
  await notifyPending(env, { now });
  const queued = await rowFor(email);
  assert.equal(queued.status, 'pending');
  assert.equal(queued.notification_sent_at, null);
  assert.equal(queued.notification_attempts, 1);
  assert.equal(queued.notification_next_at, 120);
  await notifyPending(env, { now });
  assert.equal(attempts, 1);
  clock = 120000;
  await Promise.all([notifyPending(env, { now }), notifyPending(env, { now })]);
  assert.equal(attempts, 2);
  assert.ok((await rowFor(email)).notification_sent_at);
  const expectedMessage = {
    from: 'early-access@notify.kubernautic.com',
    to: 'operator@example.test',
    subject: 'New Kubernautic Early Access request',
    text: original.id,
  };
  assert.deepEqual(messages, [expectedMessage, expectedMessage]);
  clock = 240000;
  assert.equal((await submit({ data: { ...sample, email } })).status, 202);
  await notifyPending(env, { now });
  assert.equal(attempts, 2);
});
