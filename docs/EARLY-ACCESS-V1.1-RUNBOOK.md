# Early Access v1.1 implementation handoff

The local candidate follows the [approved specification](EARLY-ACCESS-V1.1-SPEC.md). The immediate verification dispatch, omitted marketing checkbox, and monthly budget are reflected here. Production remains on v1 pending separate authorization.

## Local verification

Use Node 24, the checked-in lockfile, and installed Google Chrome for the browser checks.

```sh
npm ci
npm run test:early-access
npm run test:early-access:browser
npm run build
PUBLIC_EARLY_ACCESS_API_URL=http://127.0.0.1:8787/v1.1/early-access \
  PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run build
```

The browser harness applies the local migration set to isolated D1, builds and serves Astro, and runs Wrangler with local email simulation. Only Turnstile dummy credentials are used. Wrangler saves simulated email bodies temporarily. Keep that output local and out of shared evidence. For manual local operation, use `npm run early-access:db`, `npm run early-access:dev` and Astro at `http://localhost:4321` with the dummy build variables above. On a local Wrangler server started with `--test-scheduled`, `GET /__scheduled?cron=*/5%20*%20*%20*%20*` exercises the cron without waiting five minutes. [Cloudflare local email simulation](https://developers.cloudflare.com/email-service/observability/local-development/sending/) · [Turnstile dummy keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

The release-blocker regression tests cover an explicit provider quota response, recovery, persistent exhaustion, ambiguous probe outcomes, the six-day issuance cutoff, and restart or cleanup at seven days. The closed-mode check verifies v1 POST returns 410, all v1.1 POSTs return 503, and legacy notification recovery continues without claiming verified rows. Local qualification passed 29 automated tests, both EN/DE Chrome journeys, the isolated migration from a populated v1 database, both Astro builds and the Wrangler production-template dry run.

## Interim Operations sign-off and backup readiness

| Responsibility | Owner | Acceptance |
|---|---|---|
| Primary review, manual Cloudflare Access grants and grant evidence, queue and email reconciliation, D1 and mailbox retention and deletion, incident response and rollback | Arash Kaffamanesh | Accepted for the limited Early Access pilot |
| Interim backup duties | Arash Kaffamanesh | Accepted as part of the temporary single-person model |
| Future independent backup | Stephan Hartmann | Pending personal acceptance. Currently on vacation. Verify least-privilege permissions and complete handover before assigning active backup duties. |

Arash accepts the residual risk of running the limited pilot with one operator. This temporary model has no independent backup coverage. The shared Operations contact is [support@cloudssky.com](mailto:support@cloudssky.com). Forwarding to both contacts does not establish access to the production inbox, active coverage or delegation. The restricted production notification destination remains [ak@cloudssky.com](mailto:ak@cloudssky.com).

**Primary unavailability requires escalation and intake closure.** For planned unavailability, Arash must arrange and verify closure before stepping away. If Arash becomes unexpectedly unavailable, escalate through the shared Operations contact and the agreed release escalation path. A separately authorised person must execute and verify the closed-compatibility rollback and form-disabled Pages publication described below. Identify a reachable closure authority before opening the pilot. Keep intake closed until Arash resumes coverage or an independent backup has personally accepted the role and passed the permission checks. Arash's acceptance of the interim role does not authorise cutover or any production action.

Use named identities with MFA and least-privilege access. Record readback, the accepted scope and a date for each backup check.

| System | Future backup readiness checks |
|---|---|
| Cloudflare | Confirm account and zone membership. Confirm read access to the intake Worker, deployment/version status, cron and Email Sending activity. Separately approve and rehearse the permission to activate the sealed rollback version when delegated. Manual Access grants remain with the separately authorised primary. |
| EU D1 | Confirm read access to `kubernautic-early-access` (`bb7dc410-7ebe-4545-9df7-3d6f7c23ce8f`) for request and queue reconciliation. Keep grant recording and deletion with the primary unless separately delegated, and verify any such scoped write permission in a non-production rehearsal. |
| Mailbox | Verify authorised access to the production notification inbox and ability to locate and reconcile a test message. Confirm the operator mailbox lifecycle and any separately delegated deletion authority. Verify the support forwarding separately. |
| GitHub | Confirm access to the correct repository and Pages workflow/run status. If rollback is delegated, verify authority to manage the intake variable, cancel the launch run and dispatch the form-disabled Pages build. Exercise the procedure in a non-production rehearsal before granting production responsibility. |

At handover, record personal acceptance, scoped permissions, coverage dates and escalation contact. Review outstanding requests by reference, deadlines, holds, ambiguous sends, and the release and rollback version IDs. Transfer control in writing and revoke any temporary access on handback.

## Manual access and retention

1. Review the verified record and company affiliation. A v1 row has `intake_version = 1` with no recorded email verification. Handle such entries in the existing manual workflow without v1.1 applicant email.
2. With separately granted Access authority, make the manual grant in Cloudflare and read it back for the verified address. Record a restricted ticket or audit reference. The intake Worker and this command use only D1. Use a named, approved D1 write credential for production, without Access, settings or deployment rights. After the grant, run:

   ```sh
   node early-access/scripts/record-access-grant.mjs REQUEST_UUID OPERATOR_HANDLE ACCESS/TICKET-123 \
     --remote --confirm-existing-access-grant
   ```

   Use `--local` for the local rehearsal. The command records the actor, grant timestamp and reference, and atomically enqueues one approval message. A repeat yields no change. If a pending email is in flight, wait for the attempt to settle and read back the record before retrying. Use the job's `message_id` and Activity log to distinguish acceptance and destination-server delivery. Mailbox receipt requires an independent observation.
3. At daily review, reconcile queue counts and oldest queued age by kind and state. Review the sanitized job error code and the Activity log for ambiguous or failed sends and correlate by provider ID where present. Never reset an ambiguous send for automatic replay. For failed verification, resolve the cause and let the applicant request a fresh link within the issuance window, or start a new request once the old draft expires. An explicit `E_DAILY_LIMIT_EXCEEDED` keeps the job queued with its original identity and error code. It pauses applicant dispatch across verification, pending and approval jobs. The binding publishes no reset timestamp. At the next eligible time, D1 allows one applicant probe, still subject to the Worker budgets. Confirmed quota rejection backs off from one hour to at most 24 hours. An accepted probe reopens dispatch and an ambiguous probe leaves dispatch paused until the next eligible probe with a different job. The fixed operator notification path stays independent. Check the gate row in `early_access_email_quota_gate` and the job's `next_at`, error code, state and age during reconciliation. [Cloudflare account quota behavior](https://developers.cloudflare.com/email-service/platform/limits/) For failed acknowledgements or approvals, resolve the cause and use the approved manual communication process before the retention deadline. No automatic replay is needed after a provider bounce.
4. The cron clears expired digests and purges unverified drafts and their jobs at seven days. Resend and dispatch stop after day six so every issued token fits its full 24 hours before the original draft deadline. Emails show the absolute expiry in UTC so delayed delivery uses the same deadline. A queued verification that misses the issuance cutoff is marked cancelled until cleanup. At day seven a normal submission can atomically replace an expired draft even if cleanup has not run. Verify draft counts and cron freshness daily. For verified and legacy records, calculate deadlines from original UTC `requested_at`. Delete rejected records by day 30 or at closure if later, pending/reviewed by day 90, and approved at completed access handoff or by day 90, whichever is earlier. Treat handoff as instructions delivered or separately provided and reconciled. A delivery exception does not extend day 90. Use the [existing per-UUID procedure](early-access-mvp.md) for holds and exact-row deletion. Confirm both the request and all related jobs are absent. Do not retain token, email body or applicant details in the evidence. Reapply recorded deletions before processing following a restoration.
5. Delete internal email after reconciliation, within seven days of receipt unless a documented incident or legal hold applies. Record sanitized counts and follow the interim escalation procedure if the primary becomes unavailable. No marketing delivery. Approval to retain personal data in email and the account-specific processing and transfer review remain release gates.

## Local website privacy qualification

The website-only candidate tree `728e056f5fc649f5d32f8f7a0fb1195f0261a535` is based on `29a3825b27ccda0cb7f87282c33735e841cc6edd` with only the EN/DE notice changes. This runbook is a separate documentation change. The notices explain temporary IP use for API abuse prevention, stored language and grant evidence, and separate Access and recipient-mailbox retention.

**Local qualification PASS.** Both Astro builds completed with Node 22, covering EN/DE with intake enabled and disabled. All 29 regressions passed, including the eight v1 tests. Both Chrome registration journeys passed using local D1 and simulated email. Separate Chrome checks covered all three new disclosures, form and footer links, the language switch, and retained provider URLs in both modes.

**Worker bundle comparison PASS.** Local Wrangler dry runs matched the sealed uploaded module bytes and binding metadata for the v1.1 release `991d3aa1-b9ca-43b7-8c25-52d3ecc8d028` and closed rollback `37401f1e-5f46-46d3-bcff-c0d80db75a31`. Both modules have SHA-256 `452c73ade16224c3b947532c8dd930f9f57c20c2a4fc1d057645af1b32bc7a69`. Production was outside the local qualification scope.

## Final release gate

Management accepted the limited pilot, interim single-person Operations, the existing restricted notification destination, the qualified EN/DE notice additions and transactional-only mail. Stephan remains pending. **Cutover remains NO-GO** until an independently authorized, reachable person confirms intake closure coverage and the release owner gives explicit execution authorization. That person needs authority to activate the sealed closed version, cancel a competing Pages run and publish the form-disabled site. Record their acceptance and verify the scoped permissions. See the [Privacy evidence and management disposition](EARLY-ACCESS-V1.1-PRIVACY-EVIDENCE.md) for the applicable contract evidence and the unresolved mandatory processing and transfer checks.

**Readback, 5 December 2026 at 20:15 CET.** `kubernautic-early-access` v1 `fcdf10b0-af80-4a9c-b56f-2bbf8e09fa93` serves 100%. The qualified release and closed rollback versions above are deployable and inactive. EU D1 `bb7dc410-7ebe-4545-9df7-3d6f7c23ce8f` has exactly `0001_requests.sql`, `0002_b2b.sql` and `0003_email_quota_gate.sql`. Both upload manifests verified. The five-minute cron and Custom Domain persist, alternate URLs remain disabled, and the sending domain still has previews off. Both live forms target v1 and approved-origin CORS returned 204. [Live Pages baseline](https://github.com/openkubes/kubernautic-website/actions/runs/47544122754) used `f35f2fee2688c53f7ee8595b1c53e650b53c8b34`, whose tree equals approved v1 candidate `dc65ef6`. Feature and main history diverge. Before publication verify the resulting main tree preserves the qualified build inputs. Record the exact source SHA and both workflow run IDs.

### Two-stage cutover after explicit authorization

1. **Publish with forms disabled.** Confirm Pages uses `.github/workflows/deploy.yml` and no competing run is active. Delete repository variable `PUBLIC_EARLY_ACCESS_API_URL`, keep `PUBLIC_TURNSTILE_SITE_KEY`, then land the approved tree on `main` through the approved repository path. The `main` push triggers the first publication. Wait for successful production deployment and verify fresh EN/DE homepages, form-disabled registration pages and both notices. Read back v1 at 100%. This step disables website registration. The legacy API remains on v1 until Worker activation.
2. **Activate, then open the forms.** After the first publication is verified, set `PUBLIC_EARLY_ACCESS_API_URL=https://early-access-api.kubernautic.com/v1.1/early-access`. Changing the variable does not publish Pages. Activate the existing sealed release at 100% and start the 10-minute clock on active deployment readback. Dispatch `deploy.yml` on the same approved `main` SHA immediately. Verify both fresh language pages target v1.1 with the existing Turnstile key inside the window. Roll back if either page fails or misses the deadline. The v1 write endpoint returns 410 once the new Worker is active. The v1.1 API can accept requests and send mail from activation.

   ```sh
   gh variable set PUBLIC_EARLY_ACCESS_API_URL \
     --repo openkubes/kubernautic-website \
     --body https://early-access-api.kubernautic.com/v1.1/early-access
   npm exec -- wrangler versions deploy 991d3aa1-b9ca-43b7-8c25-52d3ecc8d028@100% --yes \
     --config .wrangler/early-access-v1.1-release-29a3825/release.wrangler.jsonc
   gh workflow run deploy.yml --ref main --repo openkubes/kubernautic-website
   ```

3. **Run the authorized smoke test and monitor.** Use one approved business mailbox. Check generic registration and duplicate responses, one draft and verification email, single-use verification, one verified pending record, one pending applicant message and one restricted operator message. Record queue states and confirmed receipt without applicant data or tokens. Manual grant and approval mail require separate authority. Watch the first two cron ticks and recheck at 24 hours. Inspect queue age, ambiguous sends, quota gate and available shared headroom against the sealed 75/day and 2,000/month applicant attempt budgets. Stop on unauthorized or duplicate delivery, wrong version or endpoint, integrity or privacy failure, or unresolved delivery ambiguity. Keep the existing binding restrictions, Turnstile, cron and schema.

## Rollback

With rollback authorization, close intake at the Worker first. Cancel any in-flight form-enabled Pages run, delete the API URL variable and dispatch the same reviewed `main` revision with forms disabled.

```sh
npm exec -- wrangler versions deploy 37401f1e-5f46-46d3-bcff-c0d80db75a31@100% --yes \
  --config .wrangler/early-access-v1.1-closed-29a3825/closed.wrangler.jsonc
gh variable delete PUBLIC_EARLY_ACCESS_API_URL --repo openkubes/kubernautic-website
gh workflow run deploy.yml --ref main --repo openkubes/kubernautic-website
```

Verify closed compatibility at 100%, 410 on v1 POST, 503 on v1.1 writes, both forms and CTAs disabled, and legacy cron preserved. Preserve the additive schema, D1 records and review history. Reconcile in-flight mail before reopening. The original v1 Worker would treat v1.1 rows as legacy notifications, so use the sealed closed version.
