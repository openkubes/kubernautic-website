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

Internal Cloudflare Email Service notifications are required for v1. The email has a fixed subject and the internal request ID as its entire body. Applicant details stay in D1, with manual review and separate manual Cloudflare Access approval. Marketing delivery stays disabled. The 5 December 2026 readback confirmed Email preview enabled on `notify.kubernautic.com`. Both notices describe that setting and Cloudflare’s approximately seven-day preview retention. [Domain settings](https://developers.cloudflare.com/email-service/configuration/domains/)

**Proposed minimum operational retention.** Keep zero routine message-content copies in Cloudflare previews. For routine troubleshooting, use the D1 attempt and sent state, Cloudflare delivery status, timestamps and message IDs, and the operator mailbox. Keep the mailbox notification until the next daily review confirms the D1 request and resolves any delivery problem. Delete it after reconciliation, with a proposed seven-day limit for routine notifications. For an unresolved incident or legal hold, record the reason, owner and review or expiry date, and delete when the exception ends. D1 keeps its separate 30/90-day lifecycle. Cloudflare publishes a 31-day analytics retention period, distinct from message previews. Record provider-managed retention and any mailbox backup or recovery windows separately. [Email Activity log](https://developers.cloudflare.com/email-service/observability/logs/) · [Email analytics](https://developers.cloudflare.com/email-service/observability/metrics-analytics/)

**Recommendation for approval.** Disable Email preview on this sending domain. Its body contains a request reference that an authorised operator can link to D1, and operational troubleshooting can use metadata and the restricted mailbox. If Privacy and Operations approve disabling it, separately authorise the setting change, verify the readback and update both notices before publishing. Until then, the current notices describe previews as enabled. [Domain settings](https://developers.cloudflare.com/email-service/configuration/domains/)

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

### Retention and deletion for approval

**Proposed queue and deletion owner:** Arash Kaffamanesh, pending final confirmation. The owner checks D1 daily, reviews submissions manually, reconciles overdue notifications, and names backup coverage. Privacy approves the notice text, processor and transfer terms, and handling of legal holds and verified rights requests before opening intake.

| State | Deadline and action |
| --- | --- |
| `rejected` | Delete by day 30 from the original submission. If rejection happens after day 30, delete during closure. |
| `pending` or `reviewed` | Delete unresolved requests by day 90 from submission. Review or duplicate submission does not restart the clock. |
| `approved` | Record the access handoff in the authorised operational channel and delete the intake row at handoff or by day 90, whichever is earlier. Close any unfulfilled handoff by day 90. Access approval and ongoing access remain a separate manual process. |

Check upcoming deadlines during daily review, using the original UTC `requested_at`. Before deletion, check the exact UUID, current state, applicable holds and any in-flight notification. Delete only the authorised row and read back that the UUID is absent. Record the date, operator and minimal closure evidence, with no applicant details or consent copy in the sign-off record. Follow the same procedure for the associated consent record, controlled copies and inbox notification under the approved retention policy. For a verified withdrawal, clear the consent fields as described above while the request can still be retained. Refer any legal hold to Privacy for an expiry or release decision. D1 has no automatic deletion job. Confirm the plan’s restricted Time Travel window and backup expiry. If a restore brings back deleted requests, reapply the recorded deletions before normal processing resumes. The EU restriction applies to D1, while Workers, Turnstile and Email Service remain covered by their respective processing terms. [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Production setup after separate approval

### Account-specific privacy checklist

The reviewed release records do not establish which contracts or transfer terms bind these accounts. For each service, record the contracting entity, plan, effective agreement and DPA where applicable, controller/processor roles, processing locations, relevant subprocessors, transfer mechanism and any required transfer assessment. Keep the agreement and evidence in the restricted approval record.

| Account and service | Verify before sign-off |
| --- | --- |
| Cloudflare account operating `kubernautic.com` and `notify.kubernautic.com` | Verify agreement coverage for DNS, Workers, EU D1, Turnstile and Email Service. Confirm applicable transfer safeguards outside the D1 database, Turnstile’s separate role for service improvement, D1 Time Travel, security logs, email delivery metadata and the approved preview setting. [Cloudflare DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) · [Cloudflare SCCs](https://www.cloudflare.com/cloudflare-customer-scc/) · [Turnstile privacy terms](https://www.cloudflare.com/turnstile-privacy-policy/) |
| GitHub organisation `openkubes`, Pages for `kubernautic-website` | Verify which terms cover this public Pages site and how GitHub handles visitor IP and security logs, including retention, roles and transfers. GitHub lists its DPA for specific paid offerings. Record whether it applies to this Pages setup. [GitHub customer terms](https://github.com/customer-terms) · [GitHub Pages data collection](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) |
| Configured operator mailbox on `cloudssky.com` | Confirm the provider, tenant owner, authorised users and backup operator. Verify agreement coverage and transfer safeguards for storage and access. Record retention, deletion, trash, backups, archival holds and any forwarding rules, including how the proposed routine notification limit will be applied. |

The website hosts the original DM Mono v16, DM Sans v17 and Space Grotesk v22 Google Fonts WOFF2 web builds locally, retaining the original weights and Unicode ranges. Full SIL Open Font License notices ship under `/fonts/`. [Pinned license source](https://github.com/google/fonts/tree/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl)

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
   smoke_user_agent=Kubernautic-Intake-Smoke/1.0
   curl -isS --user-agent "$smoke_user_agent" -X OPTIONS "$intake_url" -H 'Origin: https://kubernautic.com' \
     -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: Content-Type'
   curl -isS --user-agent "$smoke_user_agent" -X OPTIONS "$intake_url" -H 'Origin: https://example.test' \
     -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: Content-Type'
   curl -isS --user-agent "$smoke_user_agent" -X OPTIONS "$intake_url" -H 'Origin: https://kubernautic.com' \
     -H 'Access-Control-Request-Method: DELETE' -H 'Access-Control-Request-Headers: Content-Type'
   curl -isS --user-agent "$smoke_user_agent" "$intake_url" -H 'Origin: https://kubernautic.com' \
     -H 'Content-Type: application/json' \
     --data '{"email":"invalid-turnstile-smoke@example.invalid","audience":"developer","locale":"en","marketingConsent":false,"turnstileToken":"invalid-early-access-challenge"}'
   ```

   Expect `204` with the exact canonical origin in `Access-Control-Allow-Origin`, `403 origin_not_allowed` with no allow-origin header for the foreign origin, and `403 preflight_not_allowed` for `DELETE`. Verify `Cache-Control: no-store` and `400 verification_failed` for the invalid Turnstile token, and confirm the D1 request count stays unchanged. Cloudflare Browser Integrity Check may return error `1010` before the Worker sees a request from a default library User-Agent.

5. After live email approval, use a single synthetic row in the new D1 database to test the scheduled path with the form off. Check for one internal email at the confirmed mailbox, the matching request ID and a populated `notification_sent_at`. Remove the test row after recording sanitized evidence. Cron setup can take up to 15 minutes to propagate before the first scheduled run. [Cron propagation](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
6. The backend smoke test passed on 5 December 2026. Worker version `fcdf10b0-af80-4a9c-b56f-2bbf8e09fa93` is the release baseline. The operator confirmed one matching notification and D1 recorded one attempt. Opening the website uses the separate gate below.

### Website-only release gate

1. **Product** signs off the EN/DE form and manual review flow. **Privacy** signs off both notices, consent, retention, deletion and processor terms. **Operations** confirms Arash Kaffamanesh or the named alternate, verifies queue and mailbox access, and accepts responsibility for review, retention, the live test and rollback. Record separate approval for the website release itself.
2. Record the previous working Pages run and commit. At preparation, the deployed baseline was `a574b0a62c1f59389b9683ae2999a18c68dbb0bb` (run `47398715163`) and both intake variables were unset. Review `git diff origin/main HEAD` from the candidate branch after refreshing `origin/main`. Limit release changes to the Early Access feature, bilingual notices and runbook. The checked-in Pages workflow auto-deploys on a push to `main`. Treat merging to `main` and dispatching that workflow as deployment actions.
3. Only during the approved release window, set GitHub Actions repository variables `PUBLIC_EARLY_ACCESS_API_URL=https://early-access-api.kubernautic.com/v1/early-access` and `PUBLIC_TURNSTILE_SITE_KEY` to the public sitekey of the existing **Kubernautic Early Access Production** widget. Publish the exact approved candidate through `Deploy Kubernautic Website`. Record its commit and Pages run. This gate covers the website and these build variables. The intake Worker, DNS, portal, staging and Access are outside scope. [GitHub Actions variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)
4. On the canonical site, check both language versions, the privacy links and the optional unchecked marketing checkbox. Before testing, check that the operator-controlled test address has no existing D1 row. In a real browser, submit once with that address and marketing unchecked. Complete a fresh Turnstile challenge and submit the same address once more as a duplicate. Require identical `202 received` responses, one D1 row for that address in `pending` state with consent off and both consent-evidence fields empty, and one operator email whose body matches the row UUID. Compare the first and duplicate results for the same row ID, original request timestamp and consent state. After the scheduled job, verify one send attempt and a sent timestamp, then obtain operator confirmation of exactly one matching message. Compare the row for this test address rather than global D1 totals. Keep evidence limited to the test UUID, times, status and counts. Stop on mismatch or ambiguous delivery and escalate before any replay. No Access approval or marketing send is part of the smoke test.

### Website-only rollback

Clear both Actions repository variables and run `Deploy Kubernautic Website` on the approved `main` revision with intake off. If the build itself is faulty, restore the recorded previous Pages build through the approved Pages workflow. Verify the EN/DE homepages have no intake CTA, the registration routes have no forms, and the prior site still loads. Rollback of the static site leaves the API and saved D1 rows available. If cached forms must be stopped at the API, use the separate infrastructure approval below.

### Intake infrastructure rollback under separate approval

1. If intake must stop immediately, remove only `early-access-api.kubernautic.com` from the intake Worker’s **Settings → Domains & Routes**. This also stops submissions from cached website pages. Verify the hostname no longer reaches the intake Worker and that alternate URLs remain disabled. Keep the Custom Domain detached in subsequent deployments until a new launch is approved.
2. Clear both Actions repository variables and redeploy the reviewed website with intake off, or restore the previously recorded Pages artifact. Verify both localized routes have no form and the homepage has no Early Access CTA. Preserve D1 for reconciliation and normal retention. To stop sending, redeploy the dedicated intake Worker with `NOTIFY_PROVIDER=disabled`, the cron removed and the email binding omitted. Keep the intake domain detached if intake is paused. Verify the deployment and check for in-flight sends before reconciling the queue. Leave shared destination addresses, the portal, staging and their Access policies untouched.
