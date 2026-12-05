import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function grantStatement(id, actor, reference) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id ?? '') ||
      !/^[\w.-]{2,64}$/.test(actor ?? '') ||
      !/^[\w./:-]{3,100}$/.test(reference ?? '')) {
    throw new Error('Provide a request UUID, operator handle and non-personal grant evidence reference.');
  }
  return `UPDATE early_access_requests
    SET status = 'approved', access_granted_at = unixepoch(), access_granted_by = '${actor}', access_grant_ref = '${reference}'
    WHERE id = '${id}' AND intake_version = 2 AND email_verified_at IS NOT NULL AND access_granted_at IS NULL
      AND status IN ('pending', 'reviewed', 'approved') AND unixepoch(requested_at) > unixepoch() - 7776000
      AND NOT EXISTS (SELECT 1 FROM early_access_email_jobs WHERE request_id = '${id}'
        AND kind = 'pending' AND state = 'sending')
    RETURNING id, access_granted_at, access_granted_by, access_grant_ref`;
}

function main([id, actor, reference, mode, confirmation, ...extra]) {
  const local = mode === '--local' && !confirmation;
  const remote = mode === '--remote' && confirmation === '--confirm-existing-access-grant';
  if (extra.length || (!local && !remote)) {
    throw new Error('Select --local or --remote --confirm-existing-access-grant after verifying the Access grant.');
  }
  const config = local ? 'wrangler.early-access.local.jsonc' : 'wrangler.early-access.production.jsonc';
  const sql = grantStatement(id, actor, reference);
  const wrangler = fileURLToPath(new URL('../../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  const persist = process.env.EARLY_ACCESS_LOCAL_PERSIST;
  const localStorage = local && persist ? ['--persist-to', persist] : [];
  const result = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', mode, '--config', config,
    ...localStorage, '--json', '--command', sql], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('D1 did not confirm the update. Read back the record before retrying.');
  const resultSets = JSON.parse(result.stdout);
  const row = resultSets[0]?.results?.[0];
  if (!row) throw new Error('No eligible record changed. Check verification, existing grant and pending-email state.');
  console.log(JSON.stringify(row));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'D1 output could not be verified. Read back before retrying.' : error.message);
    process.exitCode = 1;
  }
}
