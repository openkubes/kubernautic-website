ALTER TABLE early_access_requests ADD COLUMN intake_version INTEGER NOT NULL DEFAULT 1 CHECK (intake_version IN (1, 2));
ALTER TABLE early_access_requests ADD COLUMN locale TEXT CHECK (locale IN ('en', 'de'));
ALTER TABLE early_access_requests ADD COLUMN email_verified_at INTEGER;
ALTER TABLE early_access_requests ADD COLUMN access_granted_at INTEGER;
ALTER TABLE early_access_requests ADD COLUMN access_granted_by TEXT;
ALTER TABLE early_access_requests ADD COLUMN access_grant_ref TEXT;

CREATE TABLE early_access_drafts (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  audience TEXT NOT NULL,
  company TEXT NOT NULL,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'de')),
  created_at INTEGER NOT NULL,
  issued_at INTEGER NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1,
  token_hash TEXT UNIQUE,
  token_expires_at INTEGER,
  verified_at INTEGER
) STRICT;

CREATE TABLE early_access_email_jobs (
  request_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verify', 'pending', 'operator', 'approval')),
  generation INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  next_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'sending', 'accepted', 'failed', 'ambiguous', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  claim TEXT,
  lease_until INTEGER,
  message_id TEXT,
  error_code TEXT,
  result_at INTEGER,
  PRIMARY KEY (request_id, kind, generation)
) STRICT;

CREATE INDEX early_access_email_due ON early_access_email_jobs (kind, state, next_at);
CREATE INDEX early_access_email_lease ON early_access_email_jobs (lease_until) WHERE state = 'sending';
CREATE INDEX early_access_draft_retention ON early_access_drafts (created_at);

CREATE TABLE early_access_email_budget (
  day INTEGER PRIMARY KEY,
  attempts INTEGER NOT NULL
) STRICT;

CREATE TRIGGER early_access_first_verification AFTER INSERT ON early_access_drafts
BEGIN
  INSERT INTO early_access_email_jobs (request_id, kind, generation, created_at, next_at)
    VALUES (NEW.id, 'verify', NEW.generation, NEW.issued_at, NEW.issued_at);
END;

CREATE TRIGGER early_access_resend_verification AFTER UPDATE OF generation ON early_access_drafts
WHEN NEW.generation > OLD.generation
BEGIN
  INSERT INTO early_access_email_jobs (request_id, kind, generation, created_at, next_at)
    VALUES (NEW.id, 'verify', NEW.generation, NEW.issued_at, NEW.issued_at);
END;

CREATE TRIGGER early_access_consume_verification AFTER UPDATE OF verified_at ON early_access_drafts
WHEN OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL
BEGIN
  INSERT INTO early_access_requests (id, email, audience, company, requested_at, marketing_consent,
                                     intake_version, locale, email_verified_at)
    VALUES (NEW.id, NEW.email, NEW.audience, NEW.company,
            strftime('%Y-%m-%dT%H:%M:%fZ', NEW.created_at, 'unixepoch'), 0, 2, NEW.locale, NEW.verified_at);
  INSERT INTO early_access_email_jobs (request_id, kind, generation, created_at, next_at)
    VALUES (NEW.id, 'operator', 0, NEW.verified_at, NEW.verified_at),
           (NEW.id, 'pending', 0, NEW.verified_at, NEW.verified_at);
  DELETE FROM early_access_drafts WHERE id = NEW.id;
END;

CREATE TRIGGER early_access_record_grant AFTER UPDATE OF access_granted_at ON early_access_requests
WHEN OLD.access_granted_at IS NULL AND NEW.access_granted_at IS NOT NULL
 AND NEW.intake_version = 2 AND NEW.email_verified_at IS NOT NULL AND NEW.status = 'approved'
 AND length(trim(NEW.access_granted_by)) > 0 AND length(trim(NEW.access_grant_ref)) > 0
BEGIN
  UPDATE early_access_email_jobs SET state = 'cancelled', result_at = NEW.access_granted_at
    WHERE request_id = NEW.id AND kind = 'pending' AND state = 'queued';
  INSERT INTO early_access_email_jobs (request_id, kind, generation, created_at, next_at)
    VALUES (NEW.id, 'approval', 0, NEW.access_granted_at, NEW.access_granted_at);
END;

CREATE TRIGGER early_access_remove_draft_jobs AFTER DELETE ON early_access_drafts
WHEN NOT EXISTS (SELECT 1 FROM early_access_requests WHERE id = OLD.id)
BEGIN
  DELETE FROM early_access_email_jobs WHERE request_id = OLD.id;
END;

CREATE TRIGGER early_access_remove_request_jobs AFTER DELETE ON early_access_requests
BEGIN
  DELETE FROM early_access_email_jobs WHERE request_id = OLD.id;
END;

CREATE TRIGGER early_access_reserve_send AFTER UPDATE OF state ON early_access_email_jobs
WHEN NEW.state = 'sending' AND OLD.state = 'queued' AND NEW.kind <> 'operator'
BEGIN
  INSERT INTO early_access_email_budget (day, attempts) VALUES (NEW.result_at / 86400, 1)
    ON CONFLICT(day) DO UPDATE SET attempts = attempts + 1;
END;
