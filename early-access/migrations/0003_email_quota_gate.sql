CREATE TABLE early_access_email_quota_gate (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_probe_at INTEGER NOT NULL DEFAULT 0,
  backoff_seconds INTEGER NOT NULL DEFAULT 0,
  probe_claim TEXT
) STRICT;

INSERT INTO early_access_email_quota_gate (id) VALUES (1);
