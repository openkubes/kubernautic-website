import { isBusinessEmail } from './business-email.mjs';

export const applicantSender = 'access@notify.kubernautic.com';
const operatorSender = 'early-access@notify.kubernautic.com';
const tokenLifetime = 86400;
const lease = 120;
const maxAttempts = 5;
const transient = new Set(['E_RATE_LIMIT_EXCEEDED', 'E_EMAIL_SENDING_NOT_READY']);
const rejected = new Set([
  'E_VALIDATION_ERROR', 'E_FIELD_MISSING', 'E_SENDER_NOT_VERIFIED',
  'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED',
  'E_RECIPIENT_NOT_ALLOWED', 'E_RECIPIENT_PLAN_RESTRICTED', 'E_RECIPIENT_SUPPRESSED',
  'E_ACCOUNT_SUSPENDED', 'E_CONTENT_TOO_LARGE',
]);

export const epochSeconds = () => Math.floor(Date.now() / 1000);

export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function sendLimit(value, fallback, maximum) {
  const cap = Number(value ?? fallback);
  return Number.isInteger(cap) && cap >= 0 && cap <= maximum ? cap : 0;
}

function applicantMessage(item, token, env) {
  const de = item.locale === 'de';
  const base = env.APP_ENV === 'local' ? env.ALLOWED_ORIGIN : 'https://kubernautic.com';
  const verifyUrl = new URL(de ? '/de/early-access/verify/' : '/early-access/verify/', base);
  verifyUrl.hash = token ?? '';
  const variants = {
    verify: de
      ? ['Geschäftliche E-Mail-Adresse bestätigen', `Bestätigen Sie Ihre E-Mail-Adresse: ${verifyUrl}\n\nDer Link ist 24 Stunden gültig. Der Portalzugang wird separat manuell freigegeben. Falls Sie keine Anfrage gestellt haben, ignorieren Sie diese E-Mail.`]
      : ['Verify your business email', `Verify your email address: ${verifyUrl}\n\nThe link expires in 24 hours. Portal access requires separate manual approval. If you did not make this request, ignore this email.`],
    pending: de
      ? ['Ihre Anfrage wartet auf Freigabe', 'Ihre E-Mail-Adresse wurde bestätigt. Wir prüfen Ihre Anfrage manuell. Der Portalzugang ist noch nicht freigegeben.']
      : ['Your request is pending approval', 'Your email address is verified. We’ll review your request manually. Portal access has not been granted yet.'],
    approval: de
      ? ['Ihr Kubernautic Early Access wurde freigegeben', 'Öffnen Sie https://portal.kubernautic.com/. Melden Sie sich mit der bestätigten geschäftlichen E-Mail-Adresse an und geben Sie den per E-Mail erhaltenen Einmalcode ein.']
      : ['Your Kubernautic Early Access is approved', 'Open https://portal.kubernautic.com/. Sign in with your verified business email address and enter the one-time PIN sent to that inbox.'],
  };
  const [subject, text] = variants[item.kind];
  return { from: applicantSender, to: item.email, subject, text };
}

async function claimJob(env, kind, now, requestId) {
  const claim = crypto.randomUUID();
  const token = kind === 'verify' ? createToken() : null;
  const db = env.DB;
  const take = db.prepare(`
    UPDATE early_access_email_jobs
    SET state = 'sending', attempts = attempts + 1, claim = ?, lease_until = ?, result_at = ?, error_code = NULL
    WHERE (request_id, kind, generation) = (
      SELECT j.request_id, j.kind, j.generation FROM early_access_email_jobs j
      WHERE j.kind = ? AND j.state = 'queued' AND j.next_at <= ?
        AND (? IS NULL OR j.request_id = ?)
        AND (j.kind = 'operator' OR COALESCE(
          (SELECT attempts FROM early_access_email_budget WHERE day = ?), 0
        ) < ? AND COALESCE((
          SELECT SUM(attempts) FROM early_access_email_budget
          WHERE day >= unixepoch(?, 'unixepoch', 'start of month') / 86400 AND day <= ?
        ), 0) < ?)
        AND (
          (j.kind = 'verify' AND EXISTS (
            SELECT 1 FROM early_access_drafts d WHERE d.id = j.request_id
              AND d.generation = j.generation AND d.created_at > ? - 604800
          ))
          OR (j.kind <> 'verify' AND EXISTS (
            SELECT 1 FROM early_access_requests r WHERE r.id = j.request_id
              AND r.intake_version = 2 AND r.email_verified_at IS NOT NULL
              AND unixepoch(r.requested_at) > ? - 7776000
              AND (j.kind = 'operator'
                OR (j.kind = 'pending' AND r.status <> 'rejected' AND r.access_granted_at IS NULL)
                OR (j.kind = 'approval' AND r.status = 'approved' AND r.access_granted_at IS NOT NULL
                    AND r.access_granted_by IS NOT NULL AND r.access_grant_ref IS NOT NULL))
          ))
        )
      ORDER BY j.next_at, j.created_at, j.request_id LIMIT 1
    )
    RETURNING request_id, attempts
  `).bind(claim, now + lease, now, kind, now, requestId, requestId,
    Math.floor(now / 86400), sendLimit(env.APPLICANT_DAILY_LIMIT, 75, 1000),
    now, Math.floor(now / 86400), sendLimit(env.APPLICANT_MONTHLY_LIMIT, 2000, 100000), now, now);
  const statements = [take];
  if (token) {
    statements.push(db.prepare(`
      UPDATE early_access_drafts SET token_hash = ?, token_expires_at = ?
      WHERE id = (SELECT request_id FROM early_access_email_jobs WHERE claim = ?)
    `).bind(await hashToken(token), now + tokenLifetime, claim));
  }
  const table = kind === 'verify' ? 'early_access_drafts' : 'early_access_requests';
  statements.push(db.prepare(`
    SELECT r.email, r.locale, r.company, r.audience, j.request_id, j.attempts
    FROM early_access_email_jobs j JOIN ${table} r ON r.id = j.request_id
    WHERE j.claim = ?
  `).bind(claim));
  const results = await db.batch(statements);
  const item = results.at(-1).results[0];
  return item ? { ...item, claim, kind, token } : null;
}

async function dispatch(env, kind, clock, requestId = null) {
  const operator = kind === 'operator';
  const binding = operator ? env.NOTIFY_OPS : env.NOTIFY_APPLICANT;
  if (typeof binding?.send !== 'function' || (operator && !env.NOTIFY_TO)) return false;
  const item = await claimJob(env, kind, clock(), requestId);
  if (!item) return false;

  let state = 'failed';
  let messageId = null;
  let errorCode = 'invalid_stored_recipient';
  let delay = 0;
  if (isBusinessEmail(item.email)) {
    const message = operator ? {
      from: operatorSender, to: env.NOTIFY_TO, subject: 'New verified Kubernautic Early Access request',
      text: `Request ID: ${item.request_id}\nEmail: ${item.email}\nRole: ${item.audience}\nCompany: ${item.company}`,
    } : applicantMessage(item, item.token, env);
    try {
      const result = await binding.send(message);
      messageId = typeof result?.messageId === 'string' ? result.messageId : null;
      state = messageId ? 'accepted' : 'ambiguous';
      errorCode = messageId ? null : 'provider_outcome_unknown';
    } catch (error) {
      const code = error?.code;
      errorCode = transient.has(code) || rejected.has(code) ? code : 'provider_outcome_unknown';
      if (transient.has(code)) {
        if (item.attempts < maxAttempts) {
          state = 'queued';
          delay = 300 * 2 ** (item.attempts - 1);
        }
      } else if (!rejected.has(code)) {
        state = 'ambiguous';
      }
    }
  }

  const now = clock();
  await env.DB.prepare(`
    UPDATE early_access_email_jobs SET state = ?, message_id = ?, error_code = ?, next_at = ?, result_at = ?,
      claim = NULL, lease_until = NULL WHERE claim = ? AND state = 'sending'
  `).bind(state, messageId, errorCode, now + delay, now, item.claim).run();
  return true;
}

export async function dispatchVerification(env, requestId, clock = epochSeconds) {
  if (env.B2B_SEND_ENABLED === 'true') await dispatch(env, 'verify', clock, requestId);
}

export async function maintainB2B(env, clock = epochSeconds) {
  const now = clock();
  await env.DB.batch([
    env.DB.prepare(`UPDATE early_access_email_jobs SET state = 'ambiguous', result_at = ?, error_code = 'lease_expired', claim = NULL, lease_until = NULL
      WHERE state = 'sending' AND lease_until <= ?`).bind(now, now),
    env.DB.prepare('DELETE FROM early_access_drafts WHERE created_at <= ? - 604800').bind(now),
    env.DB.prepare('UPDATE early_access_drafts SET token_hash = NULL, token_expires_at = NULL WHERE token_expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM early_access_email_budget WHERE day < ? - 31').bind(Math.floor(now / 86400)),
  ]);
  if (env.B2B_SEND_ENABLED !== 'true') return;
  for (const kind of ['operator', 'approval', 'pending', 'verify']) {
    for (let count = 0; count < 5; count++) {
      if (!await dispatch(env, kind, clock)) break;
    }
  }
}
