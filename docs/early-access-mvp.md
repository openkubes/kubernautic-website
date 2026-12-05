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
- The baseline Worker suite passed all eight tests. Wrangler 4.171.0 dry-ran the production example, and both Astro builds produced 38 pages. HTML checks verified the EN/DE notice links, tagline and optional unchecked consent in the enabled build, and the absence of the forms and homepage links in the disabled build. Live account integration and the real widget still require authorized verification.
- The Cloudflare Email Service revision passed all eight tests and the production configuration dry-run. Two scheduled invocations in local Wrangler, using an isolated D1 database and the local email simulator, produced one simulated message and one recorded attempt. The EN/DE notices built with the new provider. Live delivery remains a separate approval gate.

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
| `NOTIFY_PROVIDER`, `NOTIFY_TO`, `NOTIFY_OPS` | The example stays disabled. After approval, set `NOTIFY_PROVIDER=cloudflare` and replace both `NOTIFY_TO` and the binding’s `destination_address` with the single approved verified operator mailbox in the ignored production configuration. The Worker sends from `early-access@notify.kubernautic.com`. The native binding requires no email API secret. Add `"triggers": { "crons": ["*/5 * * * *"] }` to process the queue. |

Internal Cloudflare Email Service notifications are required for v1. The email has a fixed subject and the internal request ID as its entire body. Applicant details stay in D1, with manual review and separate manual Cloudflare Access approval. Marketing delivery stays disabled. Keep message previews off and confirm service terms, processing and retention before launch. [Domain settings](https://developers.cloudflare.com/email-service/configuration/domains/)

Requests themselves are the durable notification queue. Each scheduled run claims up to five due rows, marks them sent after binding acceptance, and backs off on failure. If a run stops after claiming a row, the lease expires and the row becomes eligible for retry. The binding does not document an idempotency key. A send accepted just before a crash or failed D1 acknowledgement can therefore produce a second email after the lease expires. Use the request ID to reconcile the Cloudflare Activity log and inbox before replaying or resuming an ambiguous backlog. The sent timestamp records binding acceptance. Verify actual delivery in the mailbox and check the Activity log for bounces or suppression. D1 remains the source of truth for review. [Workers binding API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/) · [Activity log](https://developers.cloudflare.com/email-service/observability/activity-log/)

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

| Approval | Required before action |
| --- | --- |
| Privacy and Product | Approve the EN/DE notices, Cloudflare Email Service processing and retention, internal-only notifications, and the named operator for manual review and deletion. |
| Cloudflare account and DNS owner | Authorize sender-domain onboarding and its DNS writes. Confirm the fixed destination and separately authorize the verification email if the mailbox is unverified. |
| Infrastructure operator | Authorize D1 and Turnstile provisioning, then the dedicated intake Worker deployment and Custom Domain. Record the deployment ID and rollback owner. |
| Mailbox operator | Authorize and observe the synthetic queued notification before enabling the public form. |
| Website release owner | Authorize the Pages release after the Worker and mailbox smoke test pass, then observe the real form smoke test. |

### Email Service domain and recipient

1. In the existing Cloudflare account, go to **Compute → Email Service → Email Sending → Onboard Domain** and select `notify.kubernautic.com`. Review the existing zone records and intended changes before confirming. Onboarding automatically writes DNS, so obtain explicit DNS approval before submitting it. Review these expected records. [Subdomain onboarding](https://developers.cloudflare.com/email-service/configuration/subdomains/)

   | Type | Cloudflare name relative to `kubernautic.com` | Purpose |
   | --- | --- | --- |
   | MX | `cf-bounce.notify` | Cloudflare-managed bounce routing |
   | TXT | `cf-bounce.notify` | Cloudflare-managed SPF |
   | TXT | `cf-bounce._domainkey.notify` | Cloudflare-managed DKIM |
   | TXT | `_dmarc.notify` | Cloudflare adds `v=DMARC1; p=reject;` if this name has no DMARC record |

   Verify the exact managed records and sending status after onboarding. Stop on conflicts or any proposed change outside the sending subdomain. Leave root-domain mail and inbound routing unchanged.
2. Read back the fixed recipient in **Compute → Email Service → Email Routing → Destination Addresses**. If the approved address is already verified in this account, reuse it. Otherwise, obtain separate permission for the verification email before adding the address. The mailbox operator clicks Cloudflare’s verification link and confirms status `Verified`. This account-level destination works for outbound sending without creating a routing rule. [Verify a destination address](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)
3. Confirm that `early-access@notify.kubernautic.com` is the sender on the onboarded domain. Record the sending-domain and destination verification states. Email Service onboarding ends here. The Worker binding, cron and website are set up in later gates. [Send bindings](https://developers.cloudflare.com/email-service/configuration/send-bindings/)

### D1, Turnstile, Worker and website

1. Confirm the target Cloudflare account and zone, that `early-access-api.kubernautic.com` is free of conflicting DNS, Worker routes and Custom Domains, and that the rate-limit namespace is dedicated. Confirm the database jurisdiction and name the intake operator. Use permissions scoped to the target account and zone for Workers, D1, Turnstile and managed domain attachment. Use the pinned Wrangler from `npm ci`.
2. In the Cloudflare dashboard, open **Turnstile → Add widget**. Name it `Kubernautic Early Access Production`, choose **Rest of World**, **Managed**, and hostname `kubernautic.com`. Leave pre-clearance off. The Worker independently checks Siteverify for the exact `kubernautic.com` hostname and `early_access` action. Store the secret in the operator’s secret manager and keep the public sitekey available for the website build. [Widget setup](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) · [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
3. Copy the example to the ignored `wrangler.early-access.production.jsonc`. Replace the account ID, then create the dedicated database and add its returned UUID to this local config. Confirm that the example hostname and namespace ID still match the approved values. If Privacy requires an EU D1 jurisdiction, add `--jurisdiction eu` to the creation command. Apply and verify the single migration. Keep `NOTIFY_PROVIDER=disabled` and omit cron triggers until the approved Worker deployment.

   ```bash
   cp -i wrangler.early-access.production.example.jsonc wrangler.early-access.production.jsonc
   prod_config=wrangler.early-access.production.jsonc
   # Fill account_id, then create D1 and fill database_id from the result.
   npm exec -- wrangler d1 create kubernautic-early-access --config "$prod_config"
   npm exec -- wrangler d1 migrations apply DB --remote --config "$prod_config"
   npm exec -- wrangler d1 migrations list DB --remote --config "$prod_config"
   ```

4. With separate deployment and live email approval, configure `NOTIFY_OPS` with the single verified `destination_address`, match `NOTIFY_TO` to it, and enable the provider and cron in the ignored production config. Supply `TURNSTILE_SECRET_KEY` via a protected temporary JSON file **outside the checkout** from the approved secret manager. Set `early_access_secret_file` to that file’s path. Deploy only the intake Worker and intake Custom Domain. Remove the temporary file after use. Verify Worker identity, D1 and email bindings, TLS, Custom Domain, disabled workers.dev and preview URLs, and the five-minute cron. Stop if the deployed binding is unrestricted or points to a different address. Record the deployment ID. Keep the website form off until the smoke test passes. Use local mocks or the local simulator for testing before this approval. A remote binding can send real email even during `wrangler dev`. [Local email simulation](https://developers.cloudflare.com/email-service/observability/local-development/sending/) · [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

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

5. After live email approval, use a single synthetic row in the new D1 database to test the scheduled path with the form off. Check for one internal email at the confirmed mailbox, the matching request ID and a populated `notification_sent_at`. Remove the test row after recording sanitized evidence. Cron setup can take up to 15 minutes to propagate before the first scheduled run. [Cron propagation](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
6. After separate website approval, set GitHub Actions **repository variables** `PUBLIC_EARLY_ACCESS_API_URL` and `PUBLIC_TURNSTILE_SITE_KEY` and publish the approved bilingual notices and forms through the existing Pages workflow. Submit first and duplicate requests with an operator-controlled test address and unchecked marketing consent. Require matching `202` receipts, one pending D1 row with no consent metadata and one internal email. Roll back on failure. [GitHub Actions variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

### Rollback

1. If intake must stop immediately, remove only `early-access-api.kubernautic.com` from the intake Worker’s **Settings → Domains & Routes**. This also stops submissions from cached website pages. Verify the hostname no longer reaches the intake Worker and that alternate URLs remain disabled. Keep the Custom Domain detached in subsequent deployments until a new launch is approved.
2. Clear both Actions repository variables and redeploy the reviewed website with intake off, or restore the previously recorded Pages artifact. Verify both localized routes have no form and the homepage has no Early Access CTA. Preserve D1 for reconciliation and normal retention. To stop sending, redeploy the dedicated intake Worker with `NOTIFY_PROVIDER=disabled`, the cron removed and the email binding omitted. Keep the intake domain detached if intake is paused. Verify the deployment and check for in-flight sends before reconciling the queue. Leave shared destination addresses, the portal, staging and their Access policies untouched.
