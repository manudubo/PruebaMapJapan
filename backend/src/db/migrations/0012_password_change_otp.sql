-- PWD-OTP-01: a signed-in user changing their password proves the mailbox with a
-- code, like sign-up ('email_verify') and recovery ('recovery'). A new purpose,
-- 'password_change', so its pending-code check and hourly cap are counted apart
-- from the other flows and a code of one purpose never verifies another.
-- Only the CHECK changes: otp_issue() already takes any purpose the CHECK allows.
-- Replacing the constraint costs a validation scan of a table DATA-01 keeps small.
-- Idempotent: drops whatever definition is there (original or already widened)
-- and adds the wide one.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_otp_codes_purpose_check' AND conrelid = to_regclass('email_otp_codes')) THEN
    ALTER TABLE email_otp_codes DROP CONSTRAINT email_otp_codes_purpose_check;
  END IF;
  ALTER TABLE email_otp_codes
    ADD CONSTRAINT email_otp_codes_purpose_check
    CHECK (purpose IN ('login', 'email_verify', 'recovery', 'password_change'));
END
$$;
