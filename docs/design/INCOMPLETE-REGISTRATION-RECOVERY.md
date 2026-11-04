# Recovery before the first app login

An interrupted passkey registration leaves an enabled Keycloak identity without credentials.
The app provisions `users` only after authentication, so recovery must work without that row.
The registration remains passkey-first; knowing an address never authorizes enrolment.

## Decision

Keep the existing email-code recovery contract and transport. For accounts absent from `users`,
resolve one enabled identity through the existing private Keycloak Admin API client in background.
Store a bounded challenge in `pending_recovery`, bound to the Keycloak subject and email destination.
Do not create a local account, verify an address or mutate credentials on a recovery request.
Unknown and known addresses receive the same public response. Do not merge different subjects by email.

After an atomic, bounded, single-use OTP check, re-resolve the identity and require the same subject.
Set the password, remove the pending passkey enrolment action, purge untrusted credentials when
appropriate, and end sessions. These cleanup steps are required for this path to report success.
Then provision the local account race-safely, advance the token security epoch and mark the email
verified. Preserve unrelated required actions. The user signs in normally afterwards.

Keycloak and PostgreSQL do not share a transaction. After a partial mutation the code stays spent;
the user can request a fresh code. If Keycloak's password-history policy rejects a reused password,
return the existing `weak_password` contract, rather than reporting an outage. No automatic rollback
can safely restore old credentials. Deletion and expiry maintenance must erase pending challenges.

The separate challenge table avoids creating placeholder business users on anonymous requests and
avoids adding Keycloak webhooks or another recovery mechanism. Migration 0023 is additive; rollback
means reverting the application while retaining the harmless table, not dropping production data.

## Input boundaries

Trim boundary whitespace in ordinary single-value form fields before shape/length validation.
Apply equivalent normalization in the browser and backend. Preserve internal spaces, passwords,
secrets and multiline free text. Email validation has no provider/domain allowlist.

## Acceptance

- Interrupted registration, zero credentials and no `users` row: a fresh browser can recover,
  set a password and use authenticated API endpoints.
- Wrong, expired and replayed codes cannot mutate credentials; parallel confirms have one winner.
- Deleted, disabled, replaced or changed-email identities cannot inherit an earlier challenge.
- Partial cleanup failures never report success or verify the local account.
- Existing recovery and its anti-enumeration, rate-limit and token-revocation tests keep passing.
- Padded emails/names normalize; whitespace-only required labels fail; passwords/free text survive.

Validated with a throwaway Postgres database and isolated Keycloak/Mailpit stack; never against
production accounts. Execution results belong in the pull request, rather than this design contract.
