CREATE TABLE early_access_requests (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  audience TEXT NOT NULL CHECK (audience IN ('developer', 'enterprise', 'provider', 'investor', 'other')),
  company TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'approved', 'rejected')),
  marketing_consent INTEGER NOT NULL CHECK (marketing_consent IN (0, 1)),
  marketing_consented_at TEXT,
  marketing_consent_version TEXT,
  notification_sent_at TEXT,
  notification_attempts INTEGER NOT NULL DEFAULT 0,
  notification_next_at INTEGER NOT NULL DEFAULT 0,
  notification_claim TEXT,
  CHECK (
    (marketing_consent = 0 AND marketing_consented_at IS NULL AND marketing_consent_version IS NULL) OR
    (marketing_consent = 1 AND marketing_consented_at IS NOT NULL AND marketing_consent_version IS NOT NULL)
  )
) STRICT;

CREATE INDEX early_access_review_queue ON early_access_requests (status, requested_at);
CREATE INDEX early_access_notification_queue ON early_access_requests (notification_next_at)
  WHERE notification_sent_at IS NULL;
