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
- The final Worker suite passed all eight tests. Wrangler 4.171.0 dry-ran the production example, and both Astro builds produced 38 pages. HTML checks verified the EN/DE notice links, tagline and optional unchecked consent in the enabled build, and the absence of the forms and homepage links in the disabled build. Live account integration and the real widget still require authorized verification. Email delivery stays disabled at launch.

Run the final release checks locally from the repository root. The Wrangler command only bundles the Worker and validates the example configuration. The Astro build uses a public placeholder and must stay local.

```bash
npm run test:early-access
WRANGLER_SEND_METRICS=false npm exec -- wrangler deploy \
  --config wrangler.early-access.production.example.jsonc --no-autoconfig --dry-run \
  --outdir .wrangler/production-readiness
PUBLIC_EARLY_ACCESS_API_URL= PUBLIC_TURNSTILE_SITE_KEY= npm run build
PUBLIC_EARLY_ACCESS_API_URL=https://early-access-api.kubernautic.com/v1/early-access \
PUBLIC_TURNSTILE_SITE_KEY=PUBLIC_TEST_SITEKEY_PLACEHOLDER npm run build
```

Check both localized pages in the disabled build for the absence of the form. In the production-shaped build, check the exact API URL, the approved tagline, each locale’s privacy link, and an optional unchecked consent field. For actual local submission, use the loopback servers and dummy widget above.

## Settings and secrets

| Setting | Location and value |
| --- | --- |
| `PUBLIC_EARLY_ACCESS_API_URL` | Astro build environment. Proposed value `https://early-access-api.kubernautic.com/v1/early-access`. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Astro build environment. Use the sitekey from the production widget. This value is public. |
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

Only the email, selected audience, optional organization, workflow state, time, optional consent evidence and delivery bookkeeping are stored. The intake database stores no IP, user agent, Turnstile token, Access cookie, JWT or OTP. Marketing consent starts unchecked and intake succeeds without it. A marked checkbox records the displayed notice version and time. Newsletter enrollment needs a separately approved confirmation process. For verified deletion requests, remove the row by UUID, check associated copies, and let restricted backups expire under the approved policy. For verified marketing withdrawal while intake remains valid, set `marketing_consent = 0`, `marketing_consented_at = NULL` and `marketing_consent_version = NULL` together for the exact UUID.

Before enabling intake publicly, have the Privacy Owner approve the EN/DE notices, lawful bases, processor and international-transfer terms, and retention. The proposed routine is to review deletion deadlines daily, delete rejected rows by 30 days from submission (or on a later rejection), delete pending or reviewed rows by 90 days from submission, and delete approved rows at handoff or by 90 days from submission, whichever comes first. The operator reads back every deletion. Confirm who covers the queue and deletion schedule, how legal holds are handled, and how backup expiry and any approved copies are handled. D1 has no automated retention job in this MVP.

## Production setup after separate approval

1. Confirm the target Cloudflare account and zone, that `early-access-api.kubernautic.com` is free of conflicting DNS, Worker routes and Custom Domains, and that the rate-limit namespace is dedicated. Confirm the database jurisdiction and name the intake operator. Use permissions scoped to the target account and zone for Workers, D1, Turnstile and managed domain attachment. Use the pinned Wrangler from `npm ci`.
2. In the Cloudflare dashboard, open **Turnstile → Add widget**. Name it `Kubernautic Early Access Production`, choose **Rest of World**, **Managed**, and hostname `kubernautic.com`. Leave pre-clearance off. The Worker independently checks Siteverify for the exact `kubernautic.com` hostname and `early_access` action. Store the secret in the operator’s secret manager and keep the public sitekey available for the website build. [Widget setup](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) · [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
3. Copy the example to the ignored `wrangler.early-access.production.jsonc`. Replace the account ID, then create the dedicated database and add its returned UUID to this local config. Confirm that the example hostname and namespace ID still match the approved values. If Privacy requires an EU D1 jurisdiction, add `--jurisdiction eu` to the creation command. Apply and verify the single migration. Keep `NOTIFY_PROVIDER=disabled`, omit cron triggers and leave all email provider bindings and credentials unset.

   ```bash
   cp -i wrangler.early-access.production.example.jsonc wrangler.early-access.production.jsonc
   prod_config=wrangler.early-access.production.jsonc
   # Fill account_id, then create D1 and fill database_id from the result.
   npm exec -- wrangler d1 create kubernautic-early-access --config "$prod_config"
   npm exec -- wrangler d1 migrations apply DB --remote --config "$prod_config"
   npm exec -- wrangler d1 migrations list DB --remote --config "$prod_config"
   ```

4. With separate deployment approval, use a protected temporary JSON file **outside the checkout**, readable only by the operator, containing the single key `TURNSTILE_SECRET_KEY` supplied by the approved secret manager. Set `early_access_secret_file` to that file’s path. Keep the secret out of shell arguments, command history, evidence and Git. The deploy attaches only the intake Custom Domain and sets the secret on the initial version. Remove the temporary secret file after use. Verify Worker identity, bindings, TLS, Custom Domain, disabled workers.dev and preview URLs, and no cron triggers. Record the deployment ID. [Wrangler deploy options](https://developers.cloudflare.com/workers/wrangler/commands/workers/) · [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

   ```bash
   npm exec -- wrangler deploy --config "$prod_config" --no-autoconfig \
     --secrets-file "${early_access_secret_file:?Set the protected secret file path}"
   npm exec -- wrangler secret list --config "$prod_config"
   npm exec -- wrangler deployments status --config "$prod_config"
   intake_url=https://early-access-api.kubernautic.com/v1/early-access
   curl -isS -X OPTIONS "$intake_url" -H 'Origin: https://kubernautic.com' \
     -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: Content-Type'
   curl -isS -X OPTIONS "$intake_url" -H 'Origin: https://example.test' \
     -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: Content-Type'
   ```

   Expect `204` with the exact canonical origin in `Access-Control-Allow-Origin`, then `403` with no allow-origin header for the foreign origin. Verify `Cache-Control: no-store` on intake responses and no `2xx` for a POST with an invalid Turnstile token. Use synthetic data for smoke tests.

5. After separate approval for the website release, set GitHub Actions **repository variables** `PUBLIC_EARLY_ACCESS_API_URL` and `PUBLIC_TURNSTILE_SITE_KEY` from the approved configuration. Release the reviewed website through its existing Pages workflow. Immediately use the real form on `https://kubernautic.com` with an operator-controlled test address, leaving marketing unchecked. Verify the localized forms and privacy links, a valid challenge, matching `202` receipts on first submission and duplicate, a single pending D1 row with no consent metadata, and zero notification attempts. Verify no change to the portal, staging or Access policies. Roll back on failure. [GitHub Actions variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

### Rollback

1. If intake must stop immediately, remove only `early-access-api.kubernautic.com` from the intake Worker’s **Settings → Domains & Routes**. This also stops submissions from cached website pages. Verify the hostname no longer reaches the intake Worker and that alternate URLs remain disabled. Keep the Custom Domain detached in subsequent deployments until a new launch is approved.
2. Clear both Actions repository variables and redeploy the reviewed website with intake off, or restore the previously recorded Pages artifact. Verify both localized routes have no form and the homepage has no Early Access CTA. Preserve D1 for reconciliation and normal retention. Keep email delivery disabled and leave the portal, staging and their Access policies untouched.
