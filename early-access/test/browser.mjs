import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

async function freePort(host) {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, host, resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

const sitePort = await freePort('localhost');
const workerPort = await freePort('127.0.0.1');
const site = 'http://localhost:' + sitePort;
const api = 'http://127.0.0.1:' + workerPort;
const env = { ...process.env, PUBLIC_EARLY_ACCESS_API_URL: api + '/v1.1/early-access',
  PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA', WRANGLER_SEND_METRICS: 'false' };
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const config = 'wrangler.early-access.local.jsonc';
const persist = await mkdtemp(join(tmpdir(), 'kubernautic-b2b-browser-'));
const children = [];
let browser;
let workerOutput = '';

function start(args, append) {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => append(String(data)));
  return child;
}

async function until(get, reason, ms = 10000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const result = await get();
    if (result) return result;
    await delay(100);
  }
  throw new Error(reason);
}

try {
  const migration = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local',
    '--config', config, '--persist-to', persist], { env, encoding: 'utf8' });
  assert.equal(migration.status, 0, 'local D1 migration');
  assert.match(migration.stdout, /0002_b2b.sql/);
  assert.match(migration.stdout, /0003_email_quota_gate.sql/);
  const astro = 'node_modules/astro/bin/astro.mjs';
  const outDir = join(persist, 'site');
  const build = spawnSync(process.execPath, [astro, 'build', '--outDir', outDir], { env, encoding: 'utf8' });
  assert.equal(build.status, 0, 'local Astro browser-test build');
  const worker = start([wrangler, 'dev', '--test-scheduled', '--local', '--ip', '127.0.0.1', '--port', String(workerPort), '--config', config,
    '--var', 'ALLOWED_ORIGIN:' + site, '--persist-to', persist], (chunk) => { workerOutput += chunk; });
  const preview = start([astro, 'preview', '--ignore-lock', '--outDir', outDir, '--host', 'localhost', '--port', String(sitePort)],
    () => {});
  await until(() => {
    if (worker.exitCode !== null) throw new Error('Local Wrangler startup exited with status ' + worker.exitCode);
    return workerOutput.includes('Ready on ' + api);
  }, 'Local Worker did not start', 20000);
  await until(async () => {
    if (preview.exitCode !== null) throw new Error('Local Astro startup exited with status ' + preview.exitCode);
    return (await fetch(site).catch(() => null))?.ok;
  }, 'Local Astro did not start');
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const externalOnVerify = [];
  let verifyPosts = 0;
  let verifying = false;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === api + '/v1.1/early-access/verify') verifyPosts++;
    if (verifying && !request.url().startsWith(site + '/') && !request.url().startsWith(api + '/')) {
      externalOnVerify.push(new URL(request.url()).origin);
    }
  });

  for (const locale of ['en', 'de']) {
    const de = locale === 'de';
    const base = de ? '/de' : '';
    const confirmButton = de ? 'E-Mail-Adresse bestätigen' : 'Verify email address';
    const formTitle = de ? 'Zugang anfragen' : 'Request Early Access';
    const resendTitle = de ? 'Bestätigungslink erneut anfordern' : 'Request another verification link';
    await page.setViewportSize(de ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.goto(site + base + '/');
    await page.getByRole('link', { name: de ? /B2B-Frühzugang anfragen/ : /Request B2B Early Access/ }).click();
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    assert.match(await page.locator('.early-access-intro').innerText(), /Community/);
    assert.equal(await page.locator('input[name="marketingConsent"]').count(), 0);
    assert.equal(await page.locator('input[name="company"]').getAttribute('required'), '');
    assert.equal(await page.locator('.early-access-panel .privacy a').first().getAttribute('href'),
      de ? '/de/datenschutz/' : '/privacy/');
    const email = `b2b-${locale}@verification.example`;
    const submit = page.getByRole('button', { name: formTitle, exact: true });
    await page.locator('[name=email]').fill(email);
    await page.locator('[name=audience]').selectOption('enterprise');
    await page.locator('[name=company]').fill('Example Organization');
    await until(() => submit.isEnabled(), 'Turnstile widget did not return a local test token', 25000);
    const post = page.waitForResponse((response) =>
      response.url() === api + '/v1.1/early-access' && response.request().method() === 'POST');
    await submit.click();
    assert.equal((await post).status(), 202);
    await page.getByText(de ? /Falls diese Anfrage/ : /If this request is eligible/).waitFor();

    const mailPath = await until(() => [...workerOutput.matchAll(/Text:\s+([^\r\n]+\.txt)/g)].at(de ? 1 : 0)?.[1],
      'Worker did not emit an immediate local verification email');
    const message = await readFile(mailPath, 'utf8');
    const link = message.match(/http:\/\/localhost:\d+\/[^\s]+\/verify\/#\S+/)?.[0];
    assert.ok(link?.startsWith(site + base + '/early-access/verify/#'));
    const before = verifyPosts;
    verifying = true;
    await page.goto(link);
    const verify = page.getByRole('button', { name: confirmButton });
    await verify.waitFor();
    assert.equal(new URL(page.url()).hash, '');
    assert.equal(verifyPosts, before, 'opening a verification URL must not consume the token');
    await verify.click();
    await page.getByText(de ? /Ihre E-Mail-Adresse ist bestätigt/ : /Your email address is verified/).waitFor();
    assert.equal(verifyPosts, before + 1);
    await page.goto(link);
    await verify.click();
    await page.getByText(de ? /Dieser Link ist ungültig/ : /This link is invalid/).waitFor();
    assert.equal(await page.getByRole('link', { name: de ? 'Neue Anfrage stellen' : 'Start a new request' })
      .getAttribute('href'), base + '/early-access/');
    verifying = false;
    await page.getByRole('link', { name: de ? 'Neuen Bestätigungslink anfordern' : resendTitle }).click();
    await page.getByRole('heading', { name: resendTitle }).waitFor();
    await page.locator('[name=email]').fill(email);
    assert.equal(await page.locator('[name=company]').isVisible(), false);
    const resend = page.getByRole('button', { name: resendTitle, exact: true });
    await until(() => resend.isEnabled(), 'Resend Turnstile widget did not return a local test token', 25000);
    const resendPost = page.waitForResponse((response) =>
      response.url() === api + '/v1.1/early-access/resend' && response.request().method() === 'POST');
    await resend.click();
    assert.equal((await resendPost).status(), 202);
    await page.getByText(de ? /Falls diese Anfrage/ : /If this request is eligible/).waitFor();
    console.log(`${locale.toUpperCase()} PASS · CTA, form, immediately dispatched local email, verification, replay and resend`);
  }
  assert.deepEqual(externalOnVerify, []);

  const cron = api + '/__scheduled?' + new URLSearchParams({ cron: '*/5 * * * *' });
  assert.equal((await fetch(cron)).status, 200);
  const statement = "SELECT id, intake_version, status FROM early_access_requests ORDER BY locale";
  const query = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', '--local', '--config',
    config, '--persist-to', persist, '--json', '--command', statement], { env, encoding: 'utf8' });
  assert.equal(query.status, 0);
  const rows = JSON.parse(query.stdout)[0].results;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.intake_version === 2 && row.status === 'pending'));
  const grant = spawnSync(process.execPath, ['early-access/scripts/record-access-grant.mjs',
    rows[0].id, 'local-operator', 'ACCESS/LOCAL-TEST', '--local'], {
    env: { ...env, EARLY_ACCESS_LOCAL_PERSIST: persist }, encoding: 'utf8',
  });
  assert.equal(grant.status, 0, grant.stderr);
  assert.equal(JSON.parse(grant.stdout).access_grant_ref, 'ACCESS/LOCAL-TEST');
  assert.equal((await fetch(cron)).status, 200);
  const results = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', '--local', '--config', config,
    '--persist-to', persist, '--json', '--command',
    "SELECT kind, COUNT(*) AS count FROM early_access_email_jobs WHERE state = 'accepted' GROUP BY kind ORDER BY kind"],
  { env, encoding: 'utf8' });
  assert.equal(results.status, 0);
  assert.deepEqual(JSON.parse(results.stdout)[0].results, [
    { kind: 'approval', count: 1 }, { kind: 'operator', count: 2 },
    { kind: 'pending', count: 2 }, { kind: 'verify', count: 2 },
  ]);
  console.log('PASS · local cron and grant command produced two review mails, two operator mails and one approval');
} finally {
  await browser?.close();
  await Promise.all(children.map((child) => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('exit', resolve);
    child.kill();
  })));
  await rm(persist, { force: true, recursive: true });
}
