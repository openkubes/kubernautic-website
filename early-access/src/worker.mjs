import { audienceLabels, challengeAction, legacyEndpoint, marketingNotice } from '../contract.mjs';
import { notifyPending } from './notifications.mjs';

import { b2bPaths, handleB2B } from './b2b.mjs';
import { epochSeconds, maintainB2B } from './b2b-notifications.mjs';
import { normalizeEmail } from './business-email.mjs';
const maxBodyBytes = 8192;
const turnstileEndpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const localSecret = '1x0000000000000000000000000000000AA';
const fields = new Set(['email', 'audience', 'company', 'locale', 'marketingConsent', 'turnstileToken']);

function reply(origin, status, code, extra = {}) {
  const headers = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
    ...extra,
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return code ? Response.json({ code }, { status, headers }) : new Response(null, { status, headers });
}

async function readJson(request) {
  const length = request.headers.get('Content-Length');
  if (length !== null && Number(length) > maxBodyBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(maxBodyBytes);
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.length > maxBodyBytes) {
        await reader.cancel();
        return null;
      }
      buffer.set(value, used);
      used += value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function registration(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !fields.has(key)) ||
      typeof input.email !== 'string' || typeof input.audience !== 'string' ||
      !Object.hasOwn(audienceLabels, input.audience) ||
      (input.locale !== 'en' && input.locale !== 'de') || typeof input.marketingConsent !== 'boolean' ||
      (input.company !== undefined && typeof input.company !== 'string') ||
      typeof input.turnstileToken !== 'string') return null;

  const email = normalizeEmail(input.email);
  const company = input.company?.trim() || null;
  if (!email ||
      (company && (company.length > 120 || /[\u0000-\u001f\u007f]/.test(company))) ||
      !input.turnstileToken || input.turnstileToken.length > 2048) return null;

  return {
    email, company, audience: input.audience, token: input.turnstileToken,
    consentVersion: input.marketingConsent ? marketingNotice[input.locale].version : null,
  };
}

async function verifyChallenge(env, token, outbound) {
  if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_HOSTNAME) throw new Error('Turnstile is unavailable');
  const res = await outbound(turnstileEndpoint, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
  });
  if (!res.ok) throw new Error('Turnstile is unavailable');
  const verification = await res.json();
  if (verification?.success !== true) {
    if (!Array.isArray(verification?.['error-codes']) ||
        verification['error-codes'].some((code) => ['internal-error', 'invalid-input-secret', 'missing-input-secret'].includes(code))) {
      throw new Error('Turnstile is unavailable');
    }
    return false;
  }
  // Cloudflare dummy credentials return a fixed example hostname and omit action.
  if (env.APP_ENV === 'local' && env.TURNSTILE_SECRET_KEY === localSecret && verification.hostname === 'example.com') return true;
  return verification.hostname === env.TURNSTILE_HOSTNAME && verification.action === challengeAction;
}

export function createWorker(outbound = fetch, clock = epochSeconds) {
  return {
    async fetch(request, env, ctx) {
      const path = new URL(request.url).pathname;
      const b2b = b2bPaths.has(path);
      if (!b2b && path !== legacyEndpoint) return reply(null, 404, 'not_found');
      const origin = request.headers.get('Origin');
      if (!origin || origin !== env.ALLOWED_ORIGIN) return reply(null, 403, 'origin_not_allowed');

      if (request.method === 'OPTIONS') {
        const method = request.headers.get('Access-Control-Request-Method');
        const headers = (request.headers.get('Access-Control-Request-Headers') || '').toLowerCase().split(',');
        if (method !== 'POST' || headers.some((header) => !['', 'content-type'].includes(header.trim()))) {
          return reply(origin, 403, 'preflight_not_allowed');
        }
        return reply(origin, 204, null, {
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
          'Vary': 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
        });
      }
      if (request.method !== 'POST') return reply(origin, 405, 'method_not_allowed', { Allow: 'POST, OPTIONS' });
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return reply(origin, 415, 'invalid_input');
      }

      if (!b2b && env.INTAKE_MODE && env.INTAKE_MODE !== 'legacy') {
        return reply(origin, 410, 'intake_moved');
      }

      try {
        const ip = request.headers.get('CF-Connecting-IP') || (env.APP_ENV === 'local' ? 'local-development' : null);
        if (!ip) return reply(origin, 403, 'request_not_allowed');
        if (!(await env.REGISTRATION_LIMIT.limit({ key: ip })).success) {
          return reply(origin, 429, 'rate_limited', { 'Retry-After': '60' });
        }
        const payload = await readJson(request);
        if (b2b) {
          if (env.B2B_SCHEMA_READY !== 'true') return reply(origin, 503, 'unavailable');
          const [status, code] = await handleB2B(path, payload, env, ctx,
            (token) => verifyChallenge(env, token, outbound), clock);
          return reply(origin, status, code);
        }
        const input = registration(payload);
        if (!input) return reply(origin, 400, 'invalid_input');
        if (!await verifyChallenge(env, input.token, outbound)) return reply(origin, 400, 'verification_failed');

        await env.DB.prepare(`
          INSERT INTO early_access_requests (
            id, email, audience, company, marketing_consent, marketing_consented_at, marketing_consent_version
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(email) DO NOTHING
        `).bind(crypto.randomUUID(), input.email, input.audience, input.company, input.consentVersion ? 1 : 0,
          input.consentVersion ? new Date().toISOString() : null, input.consentVersion).run();
        return reply(origin, 202, 'received');
      } catch {
        console.error('early_access_request_unavailable');
        return reply(origin, 503, 'unavailable');
      }
    },

    async scheduled(_event, env) {
      try {
        await notifyPending(env);
      } catch {
        console.error('early_access_notification_queue_unavailable');
      }
      if (env.B2B_SCHEMA_READY === 'true') {
        try {
          await maintainB2B(env, clock);
        } catch {
          console.error('early_access_b2b_queue_unavailable');
        }
      }
    },
  };
}

export default createWorker();
