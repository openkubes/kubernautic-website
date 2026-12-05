import { audienceLabels, b2bEndpoint } from '../contract.mjs';
import { isBusinessEmail, normalizeEmail } from './business-email.mjs';
import { dispatchVerification, draftRetention, hashToken, tokenLifetime } from './b2b-notifications.mjs';

export const b2bPaths = new Set([b2bEndpoint, `${b2bEndpoint}/resend`, `${b2bEndpoint}/verify`]);
const receipt = [202, 'received'];

export async function handleB2B(path, input, env, ctx, verifyChallenge, clock) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [400, 'invalid_input'];
  if (path.endsWith('/verify')) {
    if (env.B2B_VERIFY_ENABLED !== 'true') return [503, 'unavailable'];
    if (Object.keys(input).length !== 1 || typeof input.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
      return [400, 'invalid_link'];
    }
    const digest = await hashToken(input.token);
    const now = clock();
    const result = await env.DB.prepare(`
      UPDATE early_access_drafts SET verified_at = ?
      WHERE token_hash = ? AND token_expires_at > ? AND created_at > ? AND verified_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM early_access_requests WHERE email = early_access_drafts.email)
      RETURNING id
    `).bind(now, digest, now, now - draftRetention).first();
    return result ? [200, 'verified_pending'] : [400, 'invalid_link'];
  }

  if (env.INTAKE_MODE !== 'b2b') return [503, 'unavailable'];
  const resend = path.endsWith('/resend');
  const keys = resend ? ['email', 'locale', 'turnstileToken'] : ['email', 'audience', 'company', 'locale', 'turnstileToken'];
  const email = normalizeEmail(input.email);
  const company = typeof input.company === 'string' ? input.company.trim() : '';
  if (Object.keys(input).some((key) => !keys.includes(key)) || !email ||
      !['en', 'de'].includes(input.locale) ||
      typeof input.turnstileToken !== 'string' || !input.turnstileToken || input.turnstileToken.length > 2048 ||
      (!resend && (typeof input.audience !== 'string' || !Object.hasOwn(audienceLabels, input.audience) ||
        !company || company.length > 120 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(company)))) {
    return [400, 'invalid_input'];
  }
  if (!isBusinessEmail(email)) return [400, 'business_email_required'];
  if (!await verifyChallenge(input.turnstileToken)) return [400, 'verification_failed'];

  const now = clock();
  const row = resend ? await env.DB.prepare(`
    UPDATE early_access_drafts SET generation = generation + 1, issued_at = ?,
      token_hash = NULL, token_expires_at = NULL, locale = ?
    WHERE email = ? AND created_at >= ? AND issued_at <= ? - 900
      AND NOT EXISTS (SELECT 1 FROM early_access_email_jobs WHERE request_id = early_access_drafts.id
        AND kind = 'verify' AND generation = early_access_drafts.generation AND state IN ('sending', 'queued'))
      AND (SELECT COUNT(*) FROM early_access_email_jobs WHERE request_id = early_access_drafts.id
        AND kind = 'verify' AND created_at > ?) < 3
    RETURNING id
  `).bind(now, input.locale, email, now + tokenLifetime - draftRetention, now, now - tokenLifetime).first()
    : (await env.DB.batch([
      env.DB.prepare('DELETE FROM early_access_drafts WHERE email = ? AND created_at <= ?').bind(email, now - draftRetention),
      env.DB.prepare(`
        INSERT INTO early_access_drafts (id, email, company, audience, locale, created_at, issued_at)
        SELECT ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM early_access_requests WHERE email = ?)
        ON CONFLICT(email) DO NOTHING RETURNING id
      `).bind(crypto.randomUUID(), email, company, input.audience, input.locale, now, now, email),
    ]))[1].results[0];

  if (row && ctx && env.B2B_SEND_ENABLED === 'true') {
    ctx.waitUntil(dispatchVerification(env, row.id, clock).catch(() => {
      console.error('early_access_verification_dispatch_unavailable');
    }));
  }
  return receipt;
}
