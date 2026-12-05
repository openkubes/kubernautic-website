# Early Access registration MVP

The Astro website offers English and German request pages. A separate Worker accepts requests at `/v1/early-access` and records them in its own D1 database. Every valid submission receives the same `202 {"code":"received"}` receipt whether a row was inserted or the normalized email already existed. A repeat leaves the original request, decision, marketing consent and notification unchanged. The intake Worker has no Access credentials, bindings or API calls. Even `approved` is an operator review label. Any future portal invitation or Access seat allocation requires an independent operator decision and procedure.

## Run locally

Use Node 22 and two terminals. Use `localhost` for the site so its origin matches the local Worker configuration. The public dummy sitekey and dummy secret exercise Cloudflare Turnstile without provisioning a widget. The dummy verification response has a fixed test hostname and omits the action. That exception requires both local mode and the exact dummy secret. Production always requires the configured hostname and `early_access` action. [Cloudflare dummy keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

```bash
npm ci
npm run test:early-access
npm run early-access:db
npm run early-access:dev
```

```bash
PUBLIC_EARLY_ACCESS_API_URL=http://127.0.0.1:8787/v1/early-access \
PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA \
npm exec -- astro dev --host localhost --port 4321
```

Open `http://localhost:4321/early-access/` or `http://localhost:4321/de/early-access/`. Use reserved `example.test` addresses. An ordinary build without the two public values hides the homepage CTA and renders a non-indexable, unavailable page without input fields or the Turnstile script. `npm run build` remains the usual static website build. Cloudflare’s local data is under the ignored `.wrangler/` directory. [Cloudflare local D1](https://developers.cloudflare.com/workers/local-development/local-data/)

With both local servers running, submit a reserved test address through the form, leave marketing unchecked, then reload and submit it again. Expect the same receipt and one `pending` row. Toggle the optional consent with a different reserved address to inspect the recorded consent timestamp and version. The Worker can also be exercised directly with dummy Turnstile credentials:

```bash
curl -i http://127.0.0.1:8787/v1/early-access \
  -H 'Origin: http://localhost:4321' -H 'Content-Type: application/json' \
  --data '{"email":"runtime-check@example.test","audience":"developer","locale":"en","marketingConsent":false,"turnstileToken":"XXXX.DUMMY.TOKEN.XXXX"}'
```

### Local validation results

- Eight automated tests passed against actual local Miniflare D1 and rate-limit bindings, with fixture Siteverify and notification responses. Coverage includes malformed input, rejected challenges, simultaneous duplicates, consent evidence, CORS, notification failure and retry, and the absence of an Access call on submission.
- The local Wrangler migration applied and the running Worker returned `202` with Cloudflare's public dummy Turnstile key. Desktop and mobile Chromium smoke tests checked localized form rendering, default unchecked consent, first and repeated submission receipts through the local API, pending and retry UI, and network destinations. Only reserved test addresses were submitted.
- The unchanged default Astro build produced 38 pages with registration gated off. Production account integration, the real widget, and real notification delivery await the approved setup.

## Settings and secrets

| Setting | Location and value |
| --- | --- |
| `PUBLIC_EARLY_ACCESS_API_URL` | Astro build environment. Set the exact full intake URL. Use HTTPS for a real deployment. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Astro build environment. A public widget key only. |
| `ALLOWED_ORIGIN`, `TURNSTILE_HOSTNAME`, `APP_ENV` | Worker variables. Proposed exact website origin `https://kubernautic.com`, widget hostname `kubernautic.com`, environment `production`. Keep the site's canonical redirect behavior so browser requests originate only from the allowed host. |
| `TURNSTILE_SECRET_KEY` | Future Worker secret. Use the real widget secret only after approval. Keep it out of Astro, JSONC and Git. |
| `DB`, `REGISTRATION_LIMIT` | Dedicated D1 binding and independent rate-limit namespace. The example database ID is a placeholder. Confirm namespace uniqueness within the target account. The proposed limit is five registration attempts per trusted Cloudflare connecting IP per 60 seconds. It is approximate and per Cloudflare location, and shared IPs share a budget. CORS controls browser origin. Turnstile and rate limiting enforce the abuse controls. |
| `NOTIFY_PROVIDER`, `NOTIFY_FROM`, `NOTIFY_TO`, `RESEND_API_KEY` | Leave provider `disabled` by default. After approval, set provider to `resend`, configure the verified sender and approved operator-controlled recipient as Worker variables, and put the sending key in Worker secrets. Add `"triggers": { "crons": ["*/5 * * * *"] }` to the approved Worker configuration to enable queue processing. |

Recommended initial provider is Resend transactional email. As checked on 5 December 2026, Free is USD 0 for 3,000 emails per month and 100 per day. Pro starts at USD 20 per month for 50,000 emails. Approve the provider, sender domain, recipient and data-processing terms before setup. No delivery credentials, provider account, mailbox changes or sending are part of the local MVP. Notifications include the internal request ID and no applicant address, company or consent data. [Resend pricing](https://resend.com/pricing?product=transactional) · [Worker rate-limit behavior](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

Requests themselves are the durable notification queue. The scheduler claims a bounded batch of due rows, marks them sent only after provider acceptance, and backs off on failure. If a scheduled run stops after claiming a row, the lease expires and makes it eligible for retry. Resend deduplicates retries of the same request ID for 24 hours. An ambiguous delivery retried after that window can produce a duplicate operator notification, so check the provider before manually resending. The request remains available to review in D1 even if every notification fails. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Operator review and privacy

Use restricted operator credentials and the Cloudflare dashboard D1 Console or Wrangler. There is no public list, status lookup, CSV endpoint or automatic approval. Local examples from the repository root:

```bash
cfg=wrangler.early-access.local.jsonc
npm exec -- wrangler d1 execute DB --local --config "$cfg" --command \
  "SELECT id, email, audience, company, requested_at, status FROM early_access_requests WHERE status = 'pending' ORDER BY requested_at LIMIT 100;"
npm exec -- wrangler d1 execute DB --local --config "$cfg" --command \
  "SELECT id, requested_at, notification_attempts FROM early_access_requests WHERE notification_sent_at IS NULL ORDER BY requested_at LIMIT 100;"
# Export to a private, approved location. Do not retain local exports in Git.
(umask 077; npm exec -- wrangler d1 execute DB --local --config "$cfg" --json --command \
  "SELECT id, email, audience, company, requested_at, status, marketing_consent, marketing_consented_at, marketing_consent_version FROM early_access_requests ORDER BY requested_at;" \
  > /tmp/kubernautic-early-access-local.json)
```

For a decision, select the exact row by its UUID, then `UPDATE early_access_requests SET status = 'reviewed' WHERE id = '<request UUID>' AND status = 'pending';`. Read back the row. Use `approved` or `rejected` after human review. For production, use the authorized D1 Console or the separately approved production configuration and `--remote`. Review the pending queue even if notifications are disabled and investigate older unsent rows rather than assuming an empty mailbox means no requests.

Only the email, selected audience, optional organization, workflow state, time, optional consent evidence and delivery bookkeeping are stored. No IP, user agent, Turnstile token, Access cookie, JWT or OTP is persisted in D1. Marketing consent starts unchecked and intake succeeds without it. A marked checkbox records the displayed notice version and time only. Newsletter enrollment needs a separate approved confirmation process. For verified deletion requests, remove the row by UUID, check associated operator exports and notifications, and let provider backups expire under the approved retention policy. For marketing withdrawal while intake remains valid, clear consent, consent time and version for the verified record. Draft retention for review: delete rejected requests after 30 days, delete stale pending/reviewed requests after 90 days, and keep an approved request only through the access handoff with monthly cleanup. Align exported copies and backup retention with the same approved policy. These are proposed limits, subject to privacy review.

Both forms link to the current website privacy notices. Before enabling intake publicly, the Privacy Owner must approve updated EN/DE notices covering the registration purpose, controller and lawful basis, Turnstile, D1, notification processor, retention, rights and separate marketing consent. The existing notice describes a website without registration, and this work makes no GDPR compliance claim.

## Deployment and rollback proposal

1. Obtain explicit approval for intake provisioning, the privacy notice and consent copy, and the product's manual review owner. Confirm the new API hostname and the exact website origin. Approve the notification provider and recipient separately, or start with scheduled delivery disabled and review D1 directly.
2. Under that separate approval create the dedicated database, Turnstile widget and independent Worker. Pin the resolved production config, API hostname and rate-limit namespace. Apply the migration, set secrets through the operator's secret mechanism, and attach only the approved intake API hostname. Keep workers.dev and preview URLs disabled. Use `wrangler.early-access.production.example.jsonc` as the template.
3. Before adding the public build settings, verify CORS, the real widget hostname/action, basic abuse handling, duplicate behavior, D1 row and notification queue using approved test identities. Confirm that neither portal nor staging deployments or Access policies changed. Enable the two public build values on the approved website release. Keep notifications disabled until provider and recipient approval.
4. For rollback, restore the previous static website artifact or rebuild without both public intake values. If the API must stop accepting cached pages immediately, remove its serving route or roll back to an approved intake maintenance/deny version in a separately authorized operation. Preserve D1 and unsent rows for reconciliation. Leave the protected portal, staging and their Access policies in place. Disable the notification trigger if delivery needs to stop.
