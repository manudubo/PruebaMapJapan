-- A registration can exist only in Keycloak. Recovery must not require a first login.
-- One bounded challenge per address; no app account or verification is created on request.
CREATE TABLE IF NOT EXISTS pending_recovery (
  email text PRIMARY KEY,
  keycloak_id text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  issued_count integer NOT NULL DEFAULT 1
);
