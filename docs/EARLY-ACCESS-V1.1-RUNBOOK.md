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

The browser harness applies both migrations to isolated local D1, builds and serves Astro, and runs Wrangler with local email simulation. Only Turnstile dummy credentials are used. Wrangler saves simulated email bodies temporarily. Keep that output local and out of shared evidence. For manual local operation, use `npm run early-access:db`, `npm run early-access:dev` and Astro at `http://localhost:4321` with the dummy build variables above. On a local Wrangler server started with `--test-scheduled`, `GET /__scheduled?cron=*/5%20*%20*%20*%20*` exercises the cron without waiting five minutes. [Cloudflare local email simulation](https://developers.cloudflare.com/email-service/observability/local-development/sending/) · [Turnstile dummy keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

Local results · 23 automated tests passed, including all eight v1 regressions. The migration preserved seeded v1 consent, review and notification data. Both localized Chrome journeys passed, and the isolated cron and grant command produced two verification emails, two pending acknowledgements, two operator notifications and one approval email through the local simulator. Enabled and disabled Astro builds passed. Wrangler 4.171.0 bundled the production example in dry-run mode. Production delivery and account readiness still require separate verification.

## Manual access and retention

1. Review the verified record and company affiliation. A v1 row has `intake_version = 1` with no recorded email verification. Handle such entries in the existing manual workflow without v1.1 applicant email.
2. With separately granted Access authority, make the manual grant in Cloudflare and read it back for the verified address. Record a restricted ticket or audit reference. The intake Worker and this command use only D1. Use a named, approved D1 write credential for production, without Access, settings or deployment rights. After the grant, run:

   ```sh
   node early-access/scripts/record-access-grant.mjs REQUEST_UUID OPERATOR_HANDLE ACCESS/TICKET-123 \
     --remote --confirm-existing-access-grant
   ```

   Use `--local` for the local rehearsal. The command records the actor, grant timestamp and reference, and atomically enqueues one approval message. A repeat yields no change. If a pending email is in flight, wait for the attempt to settle and read back the record before retrying. Use the job's `message_id` and Activity log to distinguish acceptance and destination-server delivery. Mailbox receipt requires an independent observation.
3. At daily review, reconcile queue counts and oldest queued age by kind and state. Review the sanitized job error code and the Activity log for ambiguous or failed sends and correlate by provider ID where present. Never reset an ambiguous send for automatic replay. For failed verification, resolve the cause and let the applicant request a fresh link. For failed acknowledgements or approvals, resolve the cause and use the approved manual communication process before the retention deadline. No automatic replay is needed after a provider bounce.
4. The cron clears expired digests and purges unverified drafts and their jobs at seven days. Verify draft counts and cron freshness daily. For verified and legacy records, calculate deadlines from original UTC `requested_at`. Delete rejected records by day 30 or at closure if later, pending/reviewed by day 90, and approved at completed access handoff or by day 90, whichever is earlier. Treat handoff as instructions delivered or separately provided and reconciled. A delivery exception does not extend day 90. Use the [existing per-UUID procedure](early-access-mvp.md) for holds and exact-row deletion. Confirm both the request and all related jobs are absent. Do not retain token, email body or applicant details in the evidence. Reapply recorded deletions before processing following a restoration.
5. Delete internal email after reconciliation, within seven days of receipt unless a documented incident or legal hold applies. Record sanitized counts and use a named backup operator. No marketing delivery. Approval to retain personal data in email and the account-specific processing and transfer review remain release gates.

## Production prerequisites and next gates

- Pin the existing Worker name, Custom Domain, account ID, EU database UUID and secret to the verified production configuration. Keep alternate URLs off, preserve the five-minute cron, and keep the existing operator binding, verified destination and `NOTIFY_PROVIDER=cloudflare`. Use the versioned example to prepare a reviewed configuration. Its operator placeholders and disabled flags are intentional.
- Confirm Workers Paid and available account and zone quota, sending-domain status, SPF/DKIM/DMARC and previews disabled. Add the separate sender-restricted `NOTIFY_APPLICANT` binding to the same Worker. The application allows one validated stored recipient per call and reserves a D1 attempt before dispatch. The v1.1 defaults are 75 daily and 2,000 monthly applicant attempts UTC. Set caps within verified shared account headroom. Exhausted budgets leave jobs durably queued subject to retention. Queue age and failure monitoring are required for saturation. Workers Paid is needed for unverified destinations. [Cloudflare binding configuration](https://developers.cloudflare.com/email-service/configuration/send-bindings/) · [Pricing](https://developers.cloudflare.com/email-service/platform/pricing/) · [Account and zone limits](https://developers.cloudflare.com/email-service/platform/limits/)
- Obtain Product approval for the EN/DE journeys and approval copy. Obtain Privacy approval for the updated notices, lawful-basis wording, operational metadata, operator mailbox access/retention, and applicable Cloudflare, GitHub Pages and mailbox terms and transfers. Confirm primary and backup owners and the separate manual Access grant procedure.
- Separately authorize the additive EU D1 migration. Verify `0001_requests.sql` already applied and `0002_b2b.sql` is the only pending migration, then verify preserved v1 records and queue state. Seal a compatibility Worker with `B2B_SCHEMA_READY=true`, `INTAKE_MODE=closed`, `B2B_VERIFY_ENABLED=false`, `B2B_SEND_ENABLED=false` and legacy cron active. Qualify an isolated run with authorized synthetic identities and mailbox receipt before enabling production applicant sends.
- Separately authorize the Worker cutover and GitHub Pages release. Use `B2B_SCHEMA_READY=true`, `INTAKE_MODE=b2b`, `B2B_VERIFY_ENABLED=true`, `B2B_SEND_ENABLED=true`. The old POST returns 410 in this mode. Publish the exact candidate through the existing workflow with `PUBLIC_EARLY_ACCESS_API_URL=https://early-access-api.kubernautic.com/v1.1/early-access` and the existing `PUBLIC_TURNSTILE_SITE_KEY`. Verify EN/DE forms and notices, one controlled request and duplicate, link verification, one internal notification, and distinct pending and manual approval mail outcomes. No live result is qualified by the local simulation.

## Rollback

Deploy the sealed compatibility Worker with intake closed, verification and v1.1 dispatch disabled, and v1 cron preserved. Disable the website form and CTA by rebuilding without the public intake variables. Preserve the additive schema, D1 records and review history. Read back 410 on v1 POST, 503 on v1.1 writes, and unchanged legacy queue behavior. Reconcile any in-flight sends before reopening. Avoid returning to the original v1 Worker once v1.1 rows exist, since its cron would treat them as new legacy notifications. A deliberate verification-only grace period requires separate operator approval and a compatible website build.
