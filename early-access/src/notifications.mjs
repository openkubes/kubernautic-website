const leaseSeconds = 120;

async function sendWithResend(env, requestId, outbound) {
  const response = await outbound('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `early-access/${requestId}`,
    },
    body: JSON.stringify({
      from: env.NOTIFY_FROM,
      to: [env.NOTIFY_TO],
      subject: 'New Kubernautic Early Access request',
      text: `Request ${requestId} is ready for review in the Early Access operator queue.`,
    }),
  });
  if (!response.ok) throw new Error('Notification delivery failed');
}

export async function notifyPending(env, { outbound = fetch, now = Date.now } = {}) {
  // The disabled mode leaves durable queue entries visible to operators.
  if (env.NOTIFY_PROVIDER !== 'resend' || !env.RESEND_API_KEY || !env.NOTIFY_FROM || !env.NOTIFY_TO) return;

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
        ORDER BY notification_next_at, requested_at, id LIMIT 1
      )
      RETURNING id, notification_attempts
    `).bind(claim, seconds + leaseSeconds, seconds).first();
    if (!item) return;

    try {
      await sendWithResend(env, item.id, outbound);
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
