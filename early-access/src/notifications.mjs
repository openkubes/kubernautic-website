const leaseSeconds = 120;

export async function notifyPending(env, { now = Date.now } = {}) {
  // The disabled mode leaves durable queue entries visible to operators.
  if (env.NOTIFY_PROVIDER !== 'cloudflare') return;
  if (typeof env.NOTIFY_OPS?.send !== 'function' || !env.NOTIFY_TO) {
    throw new Error('Notification binding is not configured');
  }

  for (let count = 0; count < 5; count++) {
    const seconds = Math.floor(now() / 1000);
    const claim = crypto.randomUUID();
    // One statement claims a due notification so concurrent runs cannot send it together.
    const item = await env.DB.prepare(`
      UPDATE early_access_requests
      SET notification_claim = ?, notification_next_at = ?, notification_attempts = notification_attempts + 1
      WHERE id = (
        SELECT id FROM early_access_requests
        WHERE notification_sent_at IS NULL AND notification_next_at <= ?
          ${env.B2B_SCHEMA_READY === 'true' ? 'AND intake_version = 1' : ''}
        ORDER BY notification_next_at, requested_at, id LIMIT 1
      )
      RETURNING id, notification_attempts
    `).bind(claim, seconds + leaseSeconds, seconds).first();
    if (!item) return;

    try {
      await env.NOTIFY_OPS.send({
        from: 'early-access@notify.kubernautic.com',
        to: env.NOTIFY_TO,
        subject: 'New Kubernautic Early Access request',
        text: item.id,
      });
    } catch {
      const delay = Math.min(3600, 60 * 2 ** Math.min(item.notification_attempts - 1, 6));
      await env.DB.prepare(`
        UPDATE early_access_requests SET notification_claim = NULL, notification_next_at = ?
        WHERE id = ? AND notification_claim = ?
      `).bind(seconds + delay, item.id, claim).run();
      continue;
    }

    await env.DB.prepare(`
      UPDATE early_access_requests
      SET notification_sent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), notification_claim = NULL
      WHERE id = ? AND notification_claim = ?
    `).bind(item.id, claim).run();
  }
}
