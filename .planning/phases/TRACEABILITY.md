# v3.2 Traceability: requirement -> status -> commits -> tests -> summary

Rebuilt on 2026-10-04 from `git log 3c147f6..HEAD` (HEAD `33ab925`), the per-phase summaries and the code. Extended on 2026-10-08 for the PR #24 batch (`git log origin/main..HEAD`, head `2d7a734`, 89 commits; section "Post-v3.2 batch" at the end) and for the Actions results of PR #23. Extended again on 2026-10-08 for the registration batch (`git log --oneline origin/main..HEAD`, 53 commits after `d2dd404`, head `f581d45`; section "Registration batch" at the end; summaries `REG-IDP` / `REG-BE` / `REG-UI` / `REG-INT` = `qa/REGISTRATION-{IDP,BACKEND,UI,INTEGRATION}-REPORT.md`). Extended on 2026-10-09 with the v3.3 section (UX-* via PR #27, UX-MOB-01 via PR #28, PKF-01..04 via PR #29 `38b9108`, UX-NAV-02 and TEST-PARITY-01 via PR #30 `432aba5`, UX-KC-04 in PR #31; commits from `git log 6d4c4f1..460a449` and `460a449..HEAD` of the integration branch). Rows below that changed in that update are marked (updated 2026-10-08). Phases 22-26 have no PLAN.md, and most commit subjects carry no requirement ID, so IDs were matched through the files each commit touched and the summaries. Each row was checked against the current code; the full unit suites were re-run on 2026-10-04 (backend 1524, frontend 1042, both passing).

Status vocabulary (same as `REQUIREMENTS.md`): **Complete** = implemented and proven by tests or a recorded manual check. **Partial** = part of the acceptance criteria met. **Deferred** = consciously not done. **Unverified** = implemented, a required verification has not happened.

Path shorthand in the Tests column:

- `be/` = `backend/src/`, `adv/` = `backend/tests/adversarial/`, `sys/` = `backend/tests/system/`, `fe/` = `frontend/tests/`, `e2e/` = `tests/e2e/`, `ss/` = `deploy/selfhost/tests/`
- `e2e/` specs were NOT re-run in this consolidation; the ones marked (KC) need a live Keycloak and have never run in CI. See `.planning/qa/QA-INDEX.md`.
- "none" = no automated test; the evidence column says what was checked instead.

Summary docs: `20-0x` = `phases/20-critical-security/20-0x-SUMMARY.md`, `22` = `22-reliability-bugs/22-SUMMARY.md`, `23` = `23-supply-chain-a11y/23-SUMMARY.md`, `23-QA` = `23-QA-FOLLOWUP.md`, `24-BE` / `24-E2E` = `24-arch-debt/24-BACKEND-SUMMARY.md` / `24-E2E-SUMMARY.md`, `25` = `25-biz-parity/25-SUMMARY.md`, `25-B7` = `25-BIZ07-SEC22-OTP-SUMMARY.md`, `26-IDP` / `26-APP` = `26-idp-flow/26-IDP-SUMMARY.md` / `26-APPSEC-SUMMARY.md`, `REV` / `DEMO` / `QA-BE` / `QA-FE` = `.planning/qa/REVIEW-FIXES.md` / `QA-DEMO-FIXES.md` / `QA-BACKEND-REPORT.md` / `QA-FRONTEND-REPORT.md`. PR #24 reports: `A11Y` = `qa/A11Y-LCP-FOLLOWUP.md`, `HARD` = `qa/PROD-HARDENING.md`, `SELF` = `qa/SELFHOST-REPORT.md`, `INT` = `qa/INTEGRATION-REPORT.md`, `SYS` = `qa/QA-SYSTEM-REPORT.md`, `FULL` = `qa/QA-FULLSTACK-REPORT.md`, `DEBT` = `qa/E2E-DEBT-KC-CI.md`.

## Phase 20: Critical Security (commits predate `3c147f6`)

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| SEC-01 | Complete | 68a9837 (RED test 13e9a4d) | backend/tests/otp-csprng.test.ts | 20-01 |
| SEC-02 | Complete | 1e43fcb (RED f10cc43); QA hardening e048732, de4659a, d97f6c1 | fe/widgets-xss.test.ts, fe/widgets-resilience.test.ts, fe/searchbar-xss.test.ts | 20-02, QA-FE |
| SEC-03 | Complete (relay caveat) | 1e43fcb, e048732 | fe/widgets-xss.test.ts, fe/widgets-resilience.test.ts | 20-02, 20-VERIFICATION |
| SEC-04 | Complete | 4a16ff8; fix 1b9ba1d; 5165f1d; 06a730c | fe/csp-plugin.test.ts, e2e/csp.spec.ts | 20-03, 20-CSP-FOLLOWUP |
| SEC-14 | Complete | 2d326a8 | none (Terraform removal; `grep kc_admin_client_secret terraform/` is empty) | 20-01 |

## Phase 21: Deploy & Build Safety (commits predate `3c147f6`)

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| INFRA-01 | Complete | d692f0f, d2434af; later 1a55beb, 16ba3a3 | fe/workflows.test.ts; live gating UAT (3c147f6, 21-HUMAN-UAT.md) | 21-02 |
| INFRA-02 | Complete | d692f0f, d2434af | fe/workflows.test.ts; `test-backend` job (with its Postgres service) success on Actions: PR #23 head 2200c6e and push to main ed49639 (updated 2026-10-08) | 21-02 |
| INFRA-03 | Complete | 5db0cee, facc9ed | `npm run build --workspace=backend` (`wrangler deploy --dry-run`) | 21-01 |
| INFRA-04 | Complete | d2434af | none (`wrangler` in backend/package.json devDependencies) | 21-02 |
| INFRA-05 | Complete | 451beba | none (Docker healthcheck, 21-VERIFICATION) | 21-02 |
| DEP-01 | Complete | 5db0cee | `npm audit` (21-VERIFICATION) | 21-01 |

## Phase 22: Reliability Bugs

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| BUG-01 | Complete | 47dabce | fe/trip-edit-activities.test.ts | 22 |
| BUG-02 | Complete | 77554ee | fe/client.test.ts, fe/toast.test.ts | 22 |
| BUG-03 | Complete | bd61956; follow-ups 53e4a11, 5001faf | be/db/queries/users.test.ts, adv/concurrency.test.ts | 22, 25-B7, REV |
| BUG-04 | Complete | 32048b9; refined be3551f | fe/client.test.ts, be/routes/trips.test.ts | 22, REV |
| BUG-05 | Complete | 5411620 | be/db/queries/activities.test.ts, adv/reorder.test.ts | 22 |
| BUG-06 | Complete | c1a65a0 | none (doc comment) | 22 |
| BUG-07 | Complete | 4238e40 | fe/utils.test.ts, fe/dom.test.ts | 22 |
| BUG-08 | Complete | bd61956; 5001faf | be/db/queries/users.test.ts | 22, REV |
| BUG-09 | Complete | c1a65a0 | none (doc comment) | 22 |
| BUG-10 | Complete | 98c9294 | none (SETUP.md line 83 shows `worker_client_secret`) | 22 |
| BUG-11 | Complete | 4763244 | fe/trip-edit-activities.test.ts | 22 |
| BUG-12 | Complete | cea0fe5 | fe/geocoder.test.ts | 22 |
| BUG-13 | Complete | 8c625aa | none (`tsc --noEmit`) | 22 |
| BUG-14 | Complete | f898b7b | be/db/queries/trips.test.ts | 22 |
| BUG-15 | Complete | 2aaa6ca | be/routes/public.test.ts | 22 |
| BUG-16 | Complete | c244061; made atomic by 6f7990f | be/routes/auth-otp-cap.test.ts, be/db/queries/otp-issue.test.ts, adv/otp.test.ts | 22, 25-B7 |

## Phase 23: Supply Chain, Secrets & Accessibility

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| SEC-15 | Complete | 951ce1b | fe/supply-chain-a11y.test.ts, e2e/csp.spec.ts | 23 |
| SEC-16 | Complete | ba7bee8; d439e21, 46cbdbf, f129b67 | fe/supply-chain-a11y.test.ts, fe/sw-precache.test.ts, fe/sw-resilience.test.ts, e2e/qa-sw.spec.ts | 23, QA-FE, REV |
| INFRA-06 | Complete | ba7bee8 | fe/supply-chain-a11y.test.ts | 23 |
| DEP-02 | Partial | 5938fdf | none (`.gitleaksignore`, `docs/security/gitleaks-triage.md`); rotation unverified | 23 |
| DEP-03 | Complete | 264ee9e, 1a55beb; 2200c6e (two fixture fingerprints in `.gitleaksignore`) | fe/workflows.test.ts (YAML shape); `scripts/a11y-axe.mjs`; Actions: `gitleaks` and `accessibility` success on 2200c6e and on the push to main ed49639 (updated 2026-10-08) | 23, REV |
| A11Y-01 | Complete | fa14817 | fe/supply-chain-a11y.test.ts | 23 |
| A11Y-02 | Complete | 02430a7, a4e13c6; a223eff, 9f4426b, 78c96ef | fe/css-tokens.test.ts, e2e/accessibility.spec.ts, `scripts/a11y-axe.mjs` | 23, 23-QA |
| A11Y-03 | Complete | fa14817 | fe/supply-chain-a11y.test.ts | 23 |
| A11Y-04 | Complete | 02430a7, 5927313 (map names); 8de5e7f (declutter), e1e2782, 944c9e1 (updated 2026-10-08) | fe/map-aria-label.test.ts, fe/declutter.test.ts, e2e/lcp-target-size.spec.ts; axe 0 violations, Lighthouse a11y tokyo 1.00 (local) | 23, A11Y |
| A11Y-05 | Complete | a4e13c6, 59ed1d5; 1442d93 (no opacity gate, preloaded hero), edbc6b2 (lazy Leaflet), 973c9b1 (badge contrast), e1e2782 (updated 2026-10-08) | fe/lcp-budget.test.ts, fe/supply-chain-a11y.test.ts, e2e/lcp-target-size.spec.ts; LCP 5415 to 1304 ms (sandbox) | 23, A11Y |

## Phase 24: Architecture Debt & Test Coverage

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| ARCH-01 | Complete | e7de9f8 | be/db/index.test.ts | 24-BE |
| ARCH-02 | Complete | 7ef225e | be/middleware/db.test.ts, be/db/index.test.ts | 24-BE |
| ARCH-03 | Complete | f1c16c5 | be/routes/trips.test.ts, be/db/queries/ownership.test.ts | 24-BE |
| ARCH-05 | Complete | 10ce376, ef7325f, 4f3e784, a96c935 | be/validation/schemas.test.ts, be/routes/trips-validation.test.ts, be/routes/coordinates.test.ts | 25 |
| ARCH-06 | Complete | 1d1eeb9 | whole backend suite via `be/test-utils/global-setup.ts`; be/db/migrations.test.ts; `test-backend` with the `postgres:16-alpine` service success on Actions (2200c6e, ed49639) (updated 2026-10-08) | 24-BE |
| ARCH-07 | Complete (see residue) | ada2976, a78ced0, 06a03b8, 65fe3e7, 5216f19 | e2e/trip-edit.spec.ts, e2e/trips.spec.ts, e2e/search.spec.ts and others; residue: 3 `waitForTimeout`, 6 `test.skip(` in specs added later | 24-E2E |
| ARCH-08 | Complete | 02aa073 | e2e/idp-config.spec.ts | 26-IDP |
| ARCH-09 | Complete | 2fa0560, fc45438, 3c1fadc; 2200c6e (last expectation) | e2e/auth.spec.ts, trips.spec.ts, ui-consistency.spec.ts, trip-edit.spec.ts, fixtures/mockKeycloak.ts; `e2e` job success on Actions: 2200c6e and push to main ed49639 (updated 2026-10-08) | 24-E2E |
| M-01 | Complete | 6e77f9c | be/middleware/db.test.ts, adv/concurrency.test.ts | 24-BE |
| M-02 | Complete | b22fe08 | be/db/queries/ownership.test.ts | 24-BE |
| M-09 | Complete | 229fdd2, 5441e5d, 9cc9efe, 0489b0a | be/middleware/errors.test.ts, adv/input-fuzz.test.ts | 24-BE, QA-BE |
| PWA-01 | Complete | 89f060a | fe/pwa-icons.test.ts, e2e/pwa.spec.ts | 24-BE |
| DATA-01 | Complete | bb4a8b3 | be/db/queries/otp.test.ts, be/db/migrations.test.ts | 24-BE |
| DATA-02 | Complete | 9550f3e; 53e4a11 | be/db/migrations.test.ts, be/routes/users.test.ts, be/db/queries/users.test.ts | 24-BE |
| DATA-03 | Complete | 23fc348 | be/db/migrations.test.ts, be/routes/coordinates.test.ts | 24-BE |
| DATA-04 (extra) | Complete | 623917b | be/db/migrations.test.ts, adv/concurrency.test.ts | 24-BE |

## Phase 25: Business Logic & Demo Parity

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| BIZ-01 | Complete | 0583db1, cc5bcac, c380beb | fe/trip-edit-activity-form.test.ts, fe/tripAdapter.test.ts | 25 |
| BIZ-02 | Complete | aa55817, 0583db1 | be/validation/schemas.test.ts, fe/trip-edit-activity-form.test.ts | 25 |
| BIZ-03 | Complete | cc5bcac, 4612e2f, 0583db1 | fe/tripAdapter.test.ts, fe/tripDetail-view.test.ts | 25 |
| BIZ-04 | Complete | cc5bcac, 4612e2f | fe/tripAdapter.test.ts, fe/tripDetail-view.test.ts | 25 |
| BIZ-05 | Complete | e98cd93, cc5bcac | fe/trip-edit-destination-form.test.ts, fe/tripAdapter.test.ts | 25 |
| BIZ-06 | Complete | 10ce376, e98cd93, 7919cc2 | be/validation/schemas.test.ts, be/routes/trips-validation.test.ts, fe/trip-edit-destination-form.test.ts, fe/trip-edit-hotel-metadata-form.test.ts | 25 |
| BIZ-07 | Complete | 6943edd, 5e4c537, 3239c24, d8477f8 | be/routes/trips-date-coherence.test.ts, be/db/migrations.test.ts, adv/input-fuzz.test.ts, adv/concurrency.test.ts, fe/trip-edit-days.test.ts | 25-B7 |
| BIZ-08 | Complete | ef7325f | be/routes/coordinates.test.ts, be/validation/schemas.test.ts, adv/input-fuzz.test.ts | 25 |
| BIZ-09 | Complete | 4f3e784, a96c935 | be/validation/schemas.test.ts, be/routes/trips-validation.test.ts | 25 |
| BIZ-10 | Complete | 33157d1, c380beb | fe/i18n-residue.test.ts | 25 |
| BIZ-11 | Complete | 0a6c0d6, 2bee303 | fe/dates.test.ts, fe/widgets-weather.test.ts, fe/tripAdapter.test.ts | 25 |

## Phase 26: Remaining Security Hardening & IdP Flow

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| SEC-05 | Complete | d874ba2 | be/auth/keycloak-jwks-cooldown.test.ts, adv/auth-jwt.test.ts | 26-APP |
| SEC-06 | Complete | 3f3abe7 | be/middleware/auth.test.ts, adv/auth-jwt.test.ts | 26-APP |
| SEC-07 | Complete | 7e5d975, b50ca9e, 6f7990f | be/db/queries/otp-attempts.test.ts, be/routes/auth-otp-verify.test.ts, be/db/queries/otp-issue.test.ts, adv/otp.test.ts | 26-APP, 25-B7 |
| SEC-08 | Complete | 6f86b57 | be/auth/otp-email.test.ts, adv/otp.test.ts | 26-APP |
| SEC-09 | Complete | 3b5d071 | fe/passkey-list-xss.test.ts | 26-APP |
| SEC-10 | Complete | d97f6c1, de4659a | fe/search-highlight-xss.test.ts, fe/searchbar-xss.test.ts | 26-APP |
| SEC-11 | Complete | 33362a8 | e2e/idp-config.spec.ts (static), e2e/idp-theme.spec.ts (KC) | 26-IDP |
| SEC-12 | Complete | de2d7a6, 93ecc49, 8740a6e, 1a6f22a | e2e/idp-flow.spec.ts (KC), e2e/idp-config.spec.ts | 26-IDP |
| SEC-13 | Complete | b6018de, 02aa073 | e2e/idp-config.spec.ts | 26-IDP |
| SEC-17 | Partial | 9b59034; 8b4c4ca (production profile requires `ssl_required = all`) (updated 2026-10-08) | e2e/idp-config.spec.ts (negative plan checks), e2e/idp-hardening.spec.ts (live); realm dump `sslRequired=all`; real Funnel chain and Railway not validated | 26-IDP, HARD |
| SEC-18 | Complete | 7dbb9b2, 070af9c; ec2f546 (`NOMINATIM_USER_AGENT`) (updated 2026-10-08) | adv/geocode.test.ts, fe/geocoder-proxy.test.ts, fe/csp-plugin.test.ts | HARD, INT |
| SEC-19 | Complete | bdf341d | e2e/idp-config.spec.ts | 26-IDP |
| SEC-20 | Complete | a16b385 | be/middleware/security.test.ts, adv/cors-headers.test.ts | 26-APP |
| SEC-21 | Complete | 53cf540 | be/db/queries/trips-public.test.ts | 26-APP |
| SEC-22 | Complete | ea1f511 | be/routes/trips.test.ts, be/db/queries/ownership.test.ts, adv/idor.test.ts | 25-B7 |
| SEC-23 | Complete | 0e33b25; 0325e75 (origin typo), 9417514 (env-driven allow-list) (updated 2026-10-08) | be/middleware/cors.test.ts, be/middleware/cors-allowlist.test.ts, be/config/deploy-defaults.test.ts, adv/cors-headers.test.ts | 26-APP, HARD |
| SEC-24 | Complete | 3697b47 | be/routes/health.test.ts | 26-APP |
| SEC-25 | Complete | 111b910; ded6f2f (mapper pin `add_to_token_introspection=false` kept across the provider bump, see PKF-04; updated 2026-10-09) | e2e/idp-config.spec.ts | 26-IDP |
| KC-01 | Complete | de2d7a6, b6018de, 33362a8 | e2e/idp-flow.spec.ts (KC), e2e/idp-config.spec.ts | 26-IDP |

## Post-v3.2 batch (PR #24): new requirement rows

Commits: `git log origin/main..HEAD` (89, 2026-10-04 to 2026-10-08). Test files below were checked to exist in the tree; counts are the reports' figures, not re-run here.

| ID | Status | Key commits | Tests | Report |
|----|--------|-------------|-------|--------|
| PROD-01 | Complete in practice; real Gmail, phone passkeys and Funnel client IP unverified | 95c1814 (Node entry), 0844fcc (pool limits), 9eecc99 (images), 41f4b5b (compose + proxy), 4ca3d4e (deploy / apply / backup / restore), dca90c1 (bootstrap, funnel, status, update, timer), a254a98 (SMTP provider), 334fd59 + 334b6e2 (stack check script, scripts in CI), f3d4a5b (no-op redeploys, Keycloak after DB restart), a68aacf (guide), 7c36ca1 (bootstrap wiring), 2b3e8fe, d24fd98, 8fb877f (add-user.sh) | ss/scripts.test.sh (52), ss/stack-e2e.sh (40 on a fresh stack), be/node/bootstrap.test.ts, be/node/config.test.ts; `docs/SELF-HOSTING.md`; real Funnel, Gmail, passkeys not validated | SELF, INT |
| PROD-02 | Complete | 0325e75 (origin typo), 9417514 (CORS), cfea1b2 (access tokens only), 188529c (rate limits), a254a98 (SMTP), 5dc48ad (JSON logs), 4231f74 (HSTS, API CSP), 8b4c4ca + a01ab25 + 658502c (Keycloak production profile, login messages, operator docs), 7dbb9b2 (geocode) | be/config/deploy-defaults.test.ts, be/middleware/cors-allowlist.test.ts, be/auth/keycloak-token-type.test.ts, be/middleware/client-ip.test.ts, be/middleware/rate-limit.test.ts, adv/rate-limit.test.ts, be/email/smtp.test.ts, adv/otp-smtp.test.ts, be/observability/logger.test.ts, adv/log-hygiene.test.ts, be/middleware/security-https.test.ts, e2e/idp-hardening.spec.ts (live Keycloak), e2e/idp-config.spec.ts | HARD |
| PROD-03 | Complete | bda9027 | fe/auth-redirect.test.ts (23), e2e/auth-return-to.spec.ts (`@qa-noauth`), fe/trip-edit-auth.test.ts | INT |
| PROD-04 | Complete (emulator) | 297dba5 (migration 0010; test 1f8c9e0), e8b2d5a (preflight; test 4964118), ad852aa + dfd844c + 6a9896b (readiness), f2a3edb (pool listener), b4a4807 (Neon HTTP harness), 80a4951, 3ec45fd | sys/upgrade-path.test.ts, sys/deploy-pipeline.test.ts, sys/neon-http.test.ts, sys/cross-phase.test.ts, sys/property.test.ts, be/routes/health-ready.test.ts | SYS, INT |
| QA-01 | Complete (informational job) | 253cd65 (hygiene guard), ab32953, a0ebd48, 40735a7 (pacer), d427494 (Keycloak CI job), 51a0442, 086bc43, 2777b3a (provider hashes) | fe/e2e-hygiene.test.ts, fe/workflows.test.ts (12 cases for the job); `scripts/ci/keycloak-flow.sh` local runs 51 passed / 5 fixme; `Keycloak flow` workflow not concluded on Actions | DEBT, INT |

## Post-v3.2 batch: extra changes

| Item | Commit | Test |
|------|--------|------|
| Real-auth e2e: passkeys.spec left a passkey on the seeded user | 732ff25 | e2e/passkeys.spec.ts (real stack) |
| Real-auth e2e: Keycloak re-authentication prompt | 1e2b437 | e2e/passkeys.spec.ts |
| Real-auth e2e: OTP test raced the passkey-campaign redirect | f62137a | e2e/otp.spec.ts |
| Real-auth e2e: post-enrolment redirect wait | 6bac5b0 | e2e/idp-flow.spec.ts |
| trip-edit-integration was `fixme(true)` and leaked rows | 82f166a | e2e/trip-edit-integration.spec.ts |
| uat-passkeys runnable on a Terraform realm | 101eb29 | root `uat-passkeys.spec.ts` |
| `.env.test` quoting warning, `frontend/.env.example` API URL | 567583e, 6224459 | none (docs) |
| Cross-check for a missing public trip returning exactly 404 | a0ebd48 | e2e/api.spec.ts |
| Access log opt-in | 05fc94e | be/node tests |
| Keycloak provider hashes for linux and macOS | 2777b3a | CI job `init -lockfile=readonly` |
| Geocoder backlog test order independence | 0567509 | adv/geocode.test.ts |
| Reports and docs | 944c9e1, b3424c8, beb2cce, e575059, 7189eb0, 9534149, c5a301a, 77b1769, fe6cfc9, 3990641 | none |
| Reverted: `schema_out_of_date` guard | 1919b1e, d335705 | superseded by PR #23's schema guard |

Merge commits of the batch: 941e44b (A11Y), c3f4c31 (real-auth QA), eb62969 (system QA), bd38f77 (e2e hygiene and CI job), 0d99c06 (self-hosting), 0b8271b (hardening), 2d7a734 (integration).

## Extra changes not in the original requirements

### Adversarial backend QA (`QA-BE`)

| Item | Commit | Test |
|------|--------|------|
| Suite added (8 files) | f8e5ca9, d11849b (report), 1f10fe1 | adv/*.test.ts |
| F1 malformed JSON gave 500 | 0489b0a | adv/input-fuzz.test.ts |
| F2 request body cap 1 MB | ff22d8e | adv/input-fuzz.test.ts |
| F3 path ids with aliases (`0x1`, `1e0`) | 18fc941 | be/validation/ids.test.ts |
| F4 JWT `exp`/`nbf` not numeric | c878f04 | adv/auth-jwt.test.ts |
| F5 long or NUL display name locked the user out | 0267ea5 | adv/auth-jwt.test.ts |
| F6 JWT claims decoded without UTF-8 | 911882f | adv/auth-jwt.test.ts |
| F7 `javascript:` URLs accepted | 288977f | adv/input-fuzz.test.ts |
| F8 NUL characters | d2a0e9b | adv/input-fuzz.test.ts |
| F9 year 0000 dates | 094d492 | adv/input-fuzz.test.ts |
| F10 `order_index` over int4 | b056553 | adv/input-fuzz.test.ts |
| F11 unbounded `preferences` | 758eddf | adv/input-fuzz.test.ts |
| Flaky BUG-03 test (same-subject email race) | 53e4a11 | adv/concurrency.test.ts |
| PATCH of a target deleted mid-request gave 500 | d8477f8 | be/routes/trips-date-coherence.test.ts |

### Frontend QA and follow-up (`QA-FE`, `23-QA`)

| Item | Commit | Test |
|------|--------|------|
| Blocked `localStorage` broke map init | 5c74925 | fe/qa-resilience.test.ts |
| Offline PWA precache missing JS/CSS | f129b67 | fe/sw-precache.test.ts, e2e/qa-sw.spec.ts |
| Search returned items for gibberish | 8da845a | fe/search-relevance.test.ts |
| Search dropdown XSS from API data | de4659a | fe/searchbar-xss.test.ts |
| Weather/RSS garbage payloads and unsafe links | e048732 | fe/widgets-resilience.test.ts |
| No-auth e2e specs | eb3b0ef, 6f4c66a, 1ef4c81 | e2e/qa-frontend.spec.ts, e2e/qa-followup.spec.ts |
| Dark landing cards (undefined CSS vars) | a223eff, 9f4426b | fe/css-tokens.test.ts |
| Floating search button covered content | 948668d | fe/searchbar-layout.test.ts |
| Landing hang with Keycloak down; error/retry states | 8f81766, 6099e4f | fe/auth-init.test.ts, fe/auth-status-ui.test.ts, fe/dashboard-auth.test.ts |
| Double-click created two trips | e6cb2de | fe/dashboard-create-trip.test.ts |
| OTP requests used a page-relative URL | bdc6a9e | fe/otp-api-url.test.ts |
| Navbar Sign in contrast; axe on settled auth states | 78c96ef | scripts/a11y-axe.mjs |
| Map aria-label on every city page | 5927313 | fe/map-aria-label.test.ts |
| Search button kept in flow, search e2e updated | 948668d, 3c1fadc | e2e/search.spec.ts |

### Demo regressions (`DEMO`)

| Item | Commit | Test |
|------|--------|------|
| CartoDB API-key tiles replaced by OpenStreetMap | 75f549c | fe/tile-provider.test.ts, fe/tile-guard.test.ts, e2e/map-tiles.spec.ts |
| OSM usage rules documented | df8c2ef | none (docs) |
| Overview map and Cities list restored | bb7bb28 | fe/overview-map.test.ts, e2e/overview-map.spec.ts |
| Minute-based minimalist countdown | 7482082 | fe/countdown.test.ts |
| Report and screenshots | cec98d8 | none |

### Review fixes (`REV`)

| Finding | Commit | Test |
|---------|--------|------|
| M1 migrate before deploy | 16ba3a3, aa2ef99, 5a64014 | fe/workflows.test.ts, be/db/preflight.test.ts, be/db/schema-guard.test.ts |
| M2 same-repo deploys, pinned actions | 1a55beb | fe/workflows.test.ts |
| S1 trip-edit survives slow Keycloak | c4bfc51 | fe/trip-edit-auth.test.ts |
| S2 SELECT before INSERT on every request | 5001faf | be/db/queries/users.test.ts |
| S5 production-safe `import.sh` | f097ad1 | terraform/keycloak/tests/import.test.sh |
| N1 `hotel_not_found` code | be3551f | fe/client.test.ts, be/routes/trips.test.ts |
| N6 CSP fails the build on missing origins | 5165f1d | fe/csp-plugin.test.ts, fe/workflows.test.ts |
| N7 service worker resilience | d439e21, 46cbdbf | fe/sw-resilience.test.ts, fe/pwa-icons.test.ts |
| N3 swapped lat/lng caveat for 0006 | a4a6775 | none (backend/src/db/README.md) |
| Owner actions, Neon checklist, CSP origin docs | a4a6775, d247aef, ec25a02 | none |
| S3 CI Keycloak job | not built | proposal in REV |
| S4 Neon HTTP smoke test | not run | `.planning/qa/NEON-SMOKE-CHECKLIST.md` |

### Other

- `a7a0bf6`, `89afe33`, `5788eb1`, `ebbed52`, `9e8e50f`, `13062f3`, `8733c46`: phase documentation commits.
- `feb5f5e`: `terraform fmt` of the Keycloak module.
- `5ad817c`: static Keycloak/theme invariant spec, also covers SEC-11/13/19/25.
- Actions evidence for PR #23 and the push to main is from the GitHub check-runs API (checked 2026-10-08), not from a commit: head `2200c6e` had `e2e`, `accessibility`, `gitleaks`, `test-backend`, `test-frontend`, `test-scripts`, `typecheck-frontend`, `typecheck-backend`, `build-backend` and the Vercel preview comments check all successful; `ed49639` had the same plus `deploy` and `build-and-deploy`.

## Registration batch (REG-01..07; 53 commits after `d2dd404`, 2026-10-08)

Merge commits: cde9023 (IdP), 91be138 (UI), ae6c03b (backend), f26a235 (integration). Tests are files that exist in the tree; counts are the reports' figures, not re-run. `tf/` = `terraform/keycloak/tests/`.

| ID | Status | Key commits | Tests | Summary |
|----|--------|-------------|-------|---------|
| REG-01 | Unverified | 4649ea4, bd34659, 74d7556, 6aa71a6, 06fa511, fc85bc6, cfe23b4 | tf/guards.tftest.hcl (23 runs), e2e/idp-registration.spec.ts, e2e/idp-config.spec.ts (KC) | REG-IDP |
| REG-02 | Complete | 995bab6, 85f9824, 0c26e86, 5dc6c7a, dd13730 / f017a77 (`onboarding.is_new`) | be/routes/email-verify.test.ts, be/config/verified-email.test.ts, be/db/migrations.test.ts, be/db/schema-guard.test.ts, adv/email-verification.test.ts, sys/upgrade-path.test.ts | REG-BE |
| REG-03 | Complete | fdb3395, b6463b8, 86c5512 | adv/recovery.test.ts, be/auth/password-policy.test.ts, e2e/idp-registration.spec.ts (#7-#9), e2e/registration-integration.spec.ts (#4), ss/stack-e2e.sh `recover` | REG-BE, REG-INT |
| REG-04 | Complete | ea9662b, c2e9b36, 2e63d60, 64c1269, 074e7e1, 31e4472, f0c51f1, 912970b, c931572, a706211, f507242 | fe/verify-email.test.ts, fe/passkey-onboarding.test.ts, fe/dashboard-onboarding.test.ts, fe/recover-view.test.ts, fe/recover-page.test.ts, fe/password-backup.test.ts, fe/password-rules.test.ts, fe/auth-gate.test.ts, fe/registration.test.ts, e2e/registration-ui.spec.ts, e2e/registration-ui-a11y.spec.ts | REG-UI |
| REG-05 | Complete | 17a2493, b061473 | e2e/idp-flow.spec.ts (KC), e2e/registration-integration.spec.ts (#4) | REG-IDP |
| REG-06 | Complete, residual noted (PR #46, `c3ed2c4`) | a85ed2f, 4649ea4, 3160610, 003f15f, 823c180 | ss/purge-unverified.test.sh (34), ss/scripts.test.sh, tf/guards.tftest.hcl; no test for a sign-up throttle (not built) | REG-IDP |
| REG-07 | Complete (Keycloak flow job green on Actions) | d12959b, b775454, 8c70a4d, 7425a2d, b431ae3, f8c6026, 4c32341, 5b1544c, 59a0c8d, f3845e1 | be/routes/auth-flows-contract.test.ts, fe/auth-flows-contract.test.ts (both read `contracts/auth-flows.json`), e2e/registration-integration.spec.ts, e2e/idp-registration.spec.ts, fe/workflows.test.ts | REG-INT |

Other commits of the batch: 5c4fa67, b0fef8d, f3845e1 (reports and screenshots); b29ee1a (UI Playwright, REG-04); 607b4b3 (duplicate block after merging two onboarding branches); 3367cc6 (revert; compose env left to the backend); f581d45 (`.gitleaksignore` for the reCAPTCHA test-key fixtures in the guard tests).

Bugs the integration run found and fixed: recovery token without roles (b6463b8), `max_attempts` shown as a wait (d12959b), dev server dropping env variables (59a0c8d), a wrong recovery e2e assumption (8c70a4d).

## v3.3 UX & Product Polish (UX-*, UX-MOB-01, PKF-01..04, UX-KC-04, UX-NAV-02, TEST-PARITY-01, and the Phase 34 residual items; 2026-10-08 to 2026-10-09)

Shipped in six pieces: PR #27 (merged to `main` as `c7d54dc`; the seven owner-reported UX-* items), PR #28 (merged as `460a449`; UX-MOB-01), PR #29 (merged as `38b9108`; PKF-01..04, plus the v3.3 close-out docs and the Navbar XSS regression test), PR #30 (merged as `432aba5`; UX-NAV-02, TEST-PARITY-01) PR #31 (merged as `7b22618`; UX-KC-04) and PR #32 (pending; the seven Phase 34 residual items). Acceptance criteria per ID are in `REQUIREMENTS.md` (section "v3.3"); QA evidence and CI lessons in `qa/UX-REPORT.md`. `fe/` unit specs are jsdom/vitest; `tf/` = `terraform/keycloak/tests/`. Screenshot sets: `.planning/qa/screens-theme/` (Keycloak screens and `passkey-first/`), `docs/design/trip-view-screens/`, `docs/design/trip-creation-screens/`, `docs/design/mobile-screens/`. The agents' worktree merge commits are not listed.

### PR #27 (`c7d54dc`)

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| UX-KC-01 | Complete | 27 | d1e126e (theme on the base theme, no PatternFly, one flat card), d1e33f0 (focus ring on the stock checkbox), a26915c (screens), ee45857 (SEC-11 `kcSanitize` on `ssoLoginInOtherTabsUrl`) | e2e/idp-theme-static.spec.ts, e2e/idp-theme-render.spec.ts (real 26.6.1 HTML snapshots; light/dark x 375/1280; one card, 44px targets, contrast, focus, axe), e2e/idp-theme.spec.ts (KC), e2e/idp-config.spec.ts; `e2e/fixtures/idp-theme/capture.mjs` regenerates the snapshots | `qa/UX-REPORT.md`, `.planning/qa/screens-theme/`. Removed the dead `verify-email.ftl` and the `login-otp.ftl` that dropped the credential picker |
| UX-KC-02 | Complete | 27 | 17971b6 (label such as "Chrome on Android (2026-10-08)" from `userAgentData` / user agent, fallback "Passkey (date)", hidden `authenticatorLabel` field), 0534c2b | e2e/idp-theme-static.spec.ts (UA table and edge cases: empty, unknown, hostile, very long, unicode, surrogate pairs), e2e/idp-theme.spec.ts (stored label comes from the device) | Pure function in `keycloak/themes/japan-trip/login/resources/js/passkey-label.js`. Non-Chromium browsers not run |
| UX-KC-03 | Complete | 27 | c8280df (production client `root_url` / `base_url` from `config/deploy-defaults.json`; loopback guard in `terraform/keycloak/main.tf` and `keycloak-apply.sh`) | tf/guards.tftest.hcl, ss/scripts.test.sh, e2e/idp-theme.spec.ts (error-page link), e2e/idp-theme-static.spec.ts (no localhost fallback in templates) | The theme footer link uses only the client Base URL. Production still needs the image redeploy (operator) |
| UX-NAV-01 | Complete | 28 | 98caa8f (Home link carries `?home`; signed-in users stay on the landing), 52dffee (drop a fixed sleep) | fe/auth-redirect.test.ts, fe/auth-status-ui.test.ts, e2e/home-link.spec.ts | Post-login return-to (PROD-03) and the `?code=` callback untouched |
| UX-SEARCH-01 | Complete | 28 | a0d1c8d (scope resolution), 17f0ee5 (own-trips index: shared load, TTL cache, timeouts, invalidation), cbf723b (scope-aware box with loading/error/empty), 36f63fa (e2e), a2d8ecc (hint row at 375px), dbe7782 (search bar in the editor) | fe/search-scope.test.ts, fe/user-search-index.test.ts, fe/searchbar-scope.test.ts, fe/search-user-ranking.test.ts, fe/search-highlight-xss.test.ts, e2e/search-scope.spec.ts, e2e/search.spec.ts | User trips on dashboard/trip/profile, demo data elsewhere. Known gap: deep link to a day/activity is ignored by `tripDetail.ts` |
| UX-TRIP-01 | Complete | 29 | a9008b4 (logic layer), 578d531 (guided editor: Trip, Route, Share steps, live demo-style preview, autosave queue, undo, place search by text / Google Maps link / dropped pin), da62653 (e2e), ad89ef8 (jsdom views, sticky opaque save banner, design screens), dbe7782 | fe/trip-edit-model.test.ts, fe/trip-edit-store.test.ts, fe/trip-edit-saveQueue.test.ts, fe/trip-edit-placeSearch.test.ts, fe/trip-edit-views.test.ts, fe/trip-edit-nav-sortable.test.ts, fe/trip-edit-auth.test.ts, e2e/trip-edit.spec.ts, e2e/trip-edit-resilience.spec.ts (XSS strings, 0/1/60 days, 200 places, geocoder down/slow, 500/422/409, offline, double submit, undo, reorder), e2e/new-user-trip-creation.spec.ts, e2e/trip-edit-integration.spec.ts (needs a backend) | `docs/design/TRIP-CREATION-UX.md`, `docs/design/trip-creation-screens/`. Also fixed the missing `order_index` bug. Known gaps: landscape editor cramped (tightened later by 4ff7fec), drop-a-pin hint says "Click ... Esc" |
| UX-TRIP-02 | Complete | 30 | 5f47b90 (pure helpers, reusable overview map), a2c8548 (saved trip like the demo), 6a17ed8 (My Trips cards with loading and error), 2c937fa (e2e) | fe/trip-view.test.ts, fe/trip-cards.test.ts, fe/dashboard-trips-states.test.ts, fe/trip-detail-escaping.test.ts, e2e/trip-view.spec.ts, e2e/dashboard-trips.spec.ts, e2e/trips.spec.ts | `docs/design/trip-view-screens/`. Navbar stored-XSS fixed in the same PR (city labels escaped in `Navbar.ts`, 2c937fa, dbe7782). Popup and card escaping is unit-tested (`trip-detail-escaping`, XSS strings in `trip-view.spec.ts`); the Navbar escape has its own regression test (`frontend/tests/signup-entry-points.test.ts`, "city names are user input", merged in PR #29), verified to fail without the fix. Known gap: weather/news widgets are not on the trip city view |

CI fixes needed before PR #27 went green (`qa/UX-REPORT.md`, "CI lessons"): 555baa0 and dbe7782 (`test.fixme` with a reason instead of a silent skip, as the ARCH-07 guard requires), ee45857 (SEC-11 template fix and an e-mail code test racing the app load), 39ca51d (ambiguous `Sign in` submit selector, now by id), 9857701 (stale expectations: new trips open the guided editor, Home carries `?home`, trip page opens in the matched city view; two racy specs), 04a3f48 (poll for the e-mail code response in the sign-up integration spec), a3e443e (keep the app from loading in the remaining e-mail code tests), d5ca9b3 (a worktree `tests/node_modules` symlink committed by accident).

### PR #28 (`460a449`)

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| UX-MOB-01 | Complete | 31 | 9751b2c (44px coarse-pointer targets, 16px fields), 3cb1425 (Playwright projects `mobile` iPhone 13 and `mobile-android` Pixel 7, layout sweep), 8ba6797 (one-finger map pan off, two-finger hint, bigger zoom/marker hit areas), 1103e0a (navbar/search shadow-DOM sizing, city links row, search clear, 44px OTP boxes, `100dvh`, safe-area snackbar, manifest orientation unlocked), dcdb793 (touch, platform and screenshot specs), 4ff7fec (coverage doc, `e2e-mobile` CI job, landscape editor, navbar wraps below 400px) | e2e/mobile-layout.spec.ts, e2e/mobile-touch.spec.ts, e2e/mobile-platform.spec.ts, e2e/mobile-screens.spec.ts (only with `MOBILE_SCREENSHOTS`), fe/map-touch-gestures.test.ts; `ci.yml` job `e2e-mobile` | `docs/design/MOBILE-COVERAGE.md` (matrix), `docs/design/mobile-screens/`. Chromium only. Not covered, real device only: iOS Safari focus zoom and toolbar, keyboard overlap, installed PWA, a real swipe over the map, WebAuthn prompts, OTP autofill; WebKit run not done |

### PR #29 (`38b9108`), passkey-first login

Evidence: `docs/design/PASSKEY-FIRST-LOGIN.md`, `.planning/qa/screens-theme/passkey-first/` (plain / prompting / dismissed, light/dark x 375/1280), operator steps in `docs/SELF-HOSTING.md`. All verified on Keycloak 26.6.1 with a Chromium virtual authenticator.

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| PKF-01 | Complete | 32 | ded6f2f (realm passkeys on), 86f4edf (marker, auto prompt, "Sign in with a passkey" button, autofill) | e2e/idp-passkey-first.spec.ts (KC: (a) autofill sign-in, (b) auto prompt with no username posted and one POST, (c) cancel without loop, (f) no WebAuthn), e2e/idp-passkey-first-render.spec.ts (plain / prompting / dismissed, light/dark, 375/1280, axe, iframe, reload, keyboard) | Plain page without JS or WebAuthn. Unverified: real Face ID / Touch ID / Android biometrics, Safari and iOS user-gesture rule for modal `get()`, Firefox, hybrid (QR) passkeys, the `immediate` mediation (guessed from a draft; a missing passkey then looks like a cancel and the two-miss rule applies) |
| PKF-02 | Complete | 32 | 86f4edf, 0a66df3, 9353b96 | e2e/idp-passkey-first-unit.spec.ts (set/read/expire/clear/corrupt, storage off, Safari-like expiry), e2e/idp-passkey-first-static.spec.ts (nothing identifying, no cookies), e2e/idp-passkey-first.spec.ts ((d) another account clears it, (e) credential gone, (g) privacy) | Marker `jp.passkey.<realm>`, 180 days, cleared by "Use another account" and after two dismissals. ITP expiry timing not seen on a real Safari |
| PKF-03 | Complete | 32 | ded6f2f (`terraform/keycloak/flows.tf`: `passkey-done` ALTERNATIVE branch) | e2e/idp-config.spec.ts (pins both findings), e2e/idp-passkey-first.spec.ts ((h) forged assertions and a bare username get no code) | **A CONDITIONAL credential subflow fails open on 26.6.1** (a bare username got an authorization code); the extra branch is fail-closed. Order inside it matters |
| PKF-04 | Complete | 32 | ded6f2f (`versions.tf` `>= 5.8.0`, lock 5.10.0, `main.tf`, `mappers.tf`) | e2e/idp-config.spec.ts (mapper pin) | Provider 5.8+ needed for `passwordless_passkeys_enabled`; the bump defaults `add_to_token_introspection` to true, pinned false on the SEC-25 mappers. Operator: redeploy the theme, run `keycloak-apply` (plan: +5 resources, realm passkey setting updated, profile mappers no change) |

Other commit of the piece: 5ffc6e8 (design doc, operator notes, screenshots).

### PR #30 (`432aba5`), Phase 33

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| UX-NAV-02 | Complete | 33 | 39827dd (`silentCheckSsoFallback: false` in `frontend/src/auth/keycloak.ts`) | fe/auth-redirect.test.ts | When the hidden SSO iframe cannot answer (iOS blocks third-party storage) keycloak-js redirected the whole page with `prompt=none` and the CURRENT url as `redirect_uri` (`/PruebaMapJapan/`, `trip-edit.html?tripId=3`), not registered: "Invalid parameter: redirect_uri". Residual: a signed-in user on iOS with a blocked iframe sees the signed-out state until Sign in. Not seen on a real iPhone |
| TEST-PARITY-01 | Complete | 33 | eaa2dd9 (structural spec), 7642e95 (visual half), abb55da (round-trip unit test), 511fbc8 (gate independent of runner timing); fixes c47d78e + 88e006a (Day colour swatches, 44 px on coarse pointers), c684774 (return-stay popup title), ab42df6 (overview declutter) | e2e/demo-parity.spec.ts (fixtures `demoTrip.ts`, `tripSnapshot.ts`, `pixelDiff.ts`), fe/demo-roundtrip.test.ts | Rebuilds the demo in the real editor (Kyoto, Osaka, Takayama via UI; 8 destinations by search; Tokyo, Nagoya, Naoshima, Hakone, Tokyo (return) seeded); structural gate and visual gate (5% overview / 2% others, same-run diff). Normalisations N1-N3 in `tripSnapshot.ts`. Documented gap (`EXPECTED_GAPS`, product decision): `takayama-option-labels` (demo "1,2,3" vs API `is_optional`; needs `activities.option_label`). CI lessons in `qa/UX-REPORT.md`. Screenshots `docs/design/demo-parity/` |

### PR #31, Phase 33

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| UX-KC-04 | Complete (PR #31, `7b22618`); real-phone validation Unverified | 33 | fdfd24d (`?v=` cache-busting of theme assets), fe78b15 (friendly error page), e548741 (mobile audit against real Keycloak HTML) | e2e/idp-theme-cache.spec.ts, e2e/idp-theme-mobile.spec.ts (60), e2e/idp-theme-mobile-live.spec.ts (48), shared `fixtures/idp-theme/mobile-checks.ts`, asset-version test, regenerated snapshots (651 theme/passkey/config/flow tests passed locally on Keycloak 26.6.1; 16 failed on the old theme) | Root cause: production Keycloak serves theme resources with `Cache-Control: max-age=2592000` under Keycloak's own version hash; `start-dev` says no-cache, so earlier tests were blind. `template.ftl` links assets as `?v=${properties.jpAssetVersion}` (`theme.properties`, refreshed by `asset-version.mjs --write`). Friendly error pages (`error.ftl`, en + es, SEC-11 kept), mobile CSS tweaks. Residual: module imports in `passkey-first.js` not versioned (closed by UX-KC-05, PR #32). Needs the Keycloak image redeploy. Screenshots `.planning/qa/screens-theme/mobile-real/` |

### PR #32, Phase 34 (residual items)

Merge hash: `6004ef6`. Commits are on the integration branch; the agents' worktree merge commits are not listed. `tf/` = `terraform/keycloak/tests/`, `ss/` = `deploy/selfhost/tests/`, `fe/` = `frontend/tests/`. Sandbox-validated only; nothing is deployed.

| ID | Status | Phase | Key commits | Tests | Summary |
|----|--------|-------|-------------|-------|---------|
| INFRA-APPLY-01 | Complete (verified on the real realm 2026-10-14: `keycloak-apply.sh --dry-run` showed `1 to change, 0 to destroy`; apply succeeded; earlier `--dry-run` showed `No changes`) | 34 | 5fd4367 (data sources in `mappers.tf` / `main.tf` use `local.realm_name = "japan-trip"`), f39e060 (`keycloak-apply.sh` reads `terraform show -json` and stops on destroy/replace; `ALLOW_DESTROY=1`; fails closed) | tf/single-step.tftest.hcl (mocked provider; the old `keycloak_realm.japan_trip.id` references fail with "Unknown condition value"; static assertion that no `data` block references `keycloak_realm.`), ss/scripts.test.sh (113 passed) | Fixes the operator finding of an unexpected plan (6 protocol mappers and the recovery role mapping destroyed/recreated) at its probable cause: a realm update made the data sources "known after apply". Bare `terraform apply` on an EMPTY Keycloak no longer works (realm first; `keycloak-apply.sh` and `scripts/ci/keycloak-flow.sh` already `-target` it). Owner: `./scripts/keycloak-apply.sh --dry-run`, expect only the 5 `passkey_done*` creates plus in-place updates, 0 destroy/replace; if the script stops, send `deploy/selfhost/state/terraform/keycloak/plan.txt`, never `ALLOW_DESTROY` |
| INFRA-CFG-01 | Complete | 34 | f39e060 (`deploy_default` in `deploy/selfhost/scripts/lib/common.sh`) | ss/scripts.test.sh | Reads `pagesOrigin` / `appBasePath` from `config/deploy-defaults.json` with `python3 -I`; env overrides; missing file, invalid JSON or missing key dies with a clear message |
| UX-SESS-01 | Complete | 34 | babb1d2 (variables `remember_me`, `sso_session_idle_timeout`, `sso_session_max_lifespan`, `sso_session_idle_timeout_remember_me`, `sso_session_max_lifespan_remember_me`; `main.tf`; `production.tfvars.example`), f39e060 (env vars `REMEMBER_ME`, `SSO_SESSION_IDLE_TIMEOUT`, `SSO_SESSION_MAX_LIFESPAN`, `SSO_SESSION_IDLE_REMEMBER_ME`, `SSO_SESSION_MAX_REMEMBER_ME`; `.env.example`; `docs/SELF-HOSTING.md` "Keeping people signed in") | tf/sessions.tftest.hcl (13 runs; `terraform test` 45 passed), ss/scripts.test.sh | Opt-in; defaults unchanged (`remember_me=false`, 30m idle, 10h max). Format `<n>s|m|h` (30 days = `720h`, 90 days = `2160h`), production cap `2160h`, plan-time validations. Recommendation `REMEMBER_ME=true`, `720h` idle, `2160h` max. The login theme already renders the checkbox when `realm.rememberMe`. Not tried on a real Keycloak |
| UX-KC-05 | Complete | 34 | d2efb61 (`jpModules` in `theme.properties`, import map in `template.ftl`, `asset-version.mjs --root`) | e2e/idp-theme-cache.spec.ts (static: imported set equals `jpModules`; render: editing an imported file changes the requested URL; fails without the fix) | `passkey-device.js` and `passkey-webauthn.js` versioned through the existing inline import map; keys are absolute URLs. Browsers without import map support (Safari/iOS < 16.4, Chrome < 89, Firefox < 108; Chrome on iPhone follows iOS) use unversioned URLs: no breakage, residual stale-cache risk only for a future edit. Not verified: real older WebKit; the FreeMarker block is evaluated by hand in the render test (real rendering covered by `idp-flow` in CI). Optional deploy-time layer, name unverified: `KC_SPI_THEME_STATIC_MAX_AGE` |
| UX-MOB-02 | Complete | 34 | 95e87be (landscape editor chrome in `trip-edit.css`, `profile.html` inset), 68471a0 (`pickHint.ts`, pointer-aware drop-a-pin hint), 9ec0973 (Navbar as `<nav aria-label>` with `ul`/`li`/`a`, `aria-current`) | fe/trip-edit-views.test.ts, fe/signup-entry-points.test.ts, e2e/mobile-layout.spec.ts (844x390, landscape editor, profile inset, profile dialog, touch pin hint) | Content starts at 214 px instead of 277 px on 667x375; site nav not sticky; `<search-bar>` hidden on the editor in short landscape (trade-off: the editor has its own place search); profile inset 16-24 px; touch hint "Tap the map to drop the pin. Tap Cancel to stop." with a 44 px Cancel, fine pointer "Click the map ... Press Esc"; `role=tab` removed. Gaps: fine-pointer hint only unit-tested; the touch pin-hint screenshot did not show the hint; no WebKit/Firefox |
| UX-SEARCH-02 | Complete | 34 | 6799585 (`activityFocus.ts`, `focusTarget.ts`; URL never stripped, also in `map.ts` for the demo; marker index bug), a5a4b26 (popup after `moveend`) | e2e/trip-deeplink.spec.ts, e2e/search-scope.spec.ts (updated) | Search result opens the matched city, selects the day, focuses the activity (`flyTo`, popup, highlighted legend row, screen-reader announcement). `activityId` wins over name; the day disambiguates; unknown day/activity/destination index fall back gracefully. Fixed markers being indexed by activity position when an earlier activity had no pin |
| UX-TRIP-03 | Complete | 34 | d686c95 (`frontend/src/modules/tripWeather.ts`, `weatherIcons.ts` shared with `widgets.ts`) | fe/trip-weather.test.ts (66), e2e/trip-weather.spec.ts (21), `e2e/fixtures/mockOpenMeteo.ts`, `mobileScreens` additions | Open-Meteo, keyless, only for destinations with their own coordinates; window clipped to today..+14 days, max 5 days, else current plus next days with a reason; 8 s timeout; offline hides and retries on `online`; HTTP error or malformed shows "Weather unavailable right now." with `#trip-weather-retry`; 15-minute cache per ~1 km cell; CSP `connect-src` already allows `api.open-meteo.com`. News widget NOT added (third-party CORS proxies). Known: demo `WEATHER_CONDITIONS` lacks codes such as 80 and 96 ("Variable"); demo pages could reuse the date-window logic |

Decisions not taken (residual / product decisions): external cover images stay blocked by the CSP `img-src`; Takayama option labels "1,2,3" need `activities.option_label`; news widget; per-IP sign-up throttle (REG-06 stays Partial).

### PR #34, Phase 35 (sessions, dead ends, trip validation)

Merge hash: `abdbfe5`. Sandbox-validated; nothing deployed.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| SESS-01 | Complete (iOS Safari, Tailscale/LNA unverified) | 35 | fe/auth-session*.test.ts, fe/auth-cross-tab.test.ts, e2e/session-lifecycle.spec.ts (14), live check on local Keycloak | See `docs/design/SESSION-MANAGEMENT.md`. Open gaps G3 residual, G5, G6 |
| UX-KC-06 | Complete | 35 | e2e/idp-theme-static, idp-theme-clientless, idp-theme-mobile-live, render snapshots | `docs/design/THEME-ERROR-PAGES.md`. Deploy: Keycloak image only |
| TRIP-VAL-01 | Complete (cause of the owner's 422 not found) | 35 | contracts/trip-field-corpus.json (57 cases), backend trip-field-corpus + validation-log tests, fe/dashboard-create-trip-validation, e2e/trip-create-validation (16) | Modal validation, year 0000, cover NUL; PATCH autosave 422s do not use the new mapping |

### PR #35, Phase 36 (Phase 35 follow-ups)

Merge hash: `51604a4`. Sandbox-validated; nothing deployed.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| SESS-02 | Complete (fakes only; no real Keycloak/backend) | 36 | fe/client.test.ts (401 block), e2e/session-401.spec.ts (5, fail on old code) | G5: revalidate once + retry once, latch on persistent 401, notice, never a redirect. A Keycloak outage during revalidation also shows the notice |
| INFRA-RT-01 | Complete in the repo; Unverified on the real realm | 36 | tf/refresh-tokens.tftest.hcl (8), tf/webauthn.tftest.hcl (2) (`terraform test` 55), ss/scripts.test.sh (141), live on Keycloak 26.6.1 (rotation, in-place update) | `REVOKE_REFRESH_TOKEN` (default false; max reuse 1 when rotating), `WEBAUTHN_DISCOVERABLE_CREDENTIAL` (default false; `discoverable_credential` fails on 26.6.1, requires >= 26.7.0). Provider `>= 5.9.0`. Owner steps in `docs/SELF-HOSTING.md` |
| E2E-03 | Implemented; Unverified until first CI run | 36 | fe/workflows.test.ts (2 guards); CI job `e2e-webkit` | `webkit` (65) + `mobile-webkit` (57); passkeys stay Chromium; 3 CDP gesture tests `fixme` on WebKit |

### PR #36, Phase 37 (real-stack validation and findings)

Merge hash: `b3b4c72`. Sandbox-validated; the real-stack spec ran against hand-built local stack, not Actions.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| TEST-REAL-01 | Complete locally; Unverified on Actions | 37 | e2e/real-stack-journeys.spec.ts (11) | Step added to `keycloak-flow.yml` after registration-integration; chromium only; mutations: API 401 handler calling `login()`, `onAuthLogout` no-op, cross-tab logout ignored |
| SESS-03 | Complete | 37 | fe/dashboard-account-failure.test.ts, e2e/session-401-new-device.spec.ts | `startCampaigns` only when `getMe` succeeded |
| TRIP-LIST-01 | Complete | 37 | backend db/queries/trips.test.ts (8), routes/trips.test.ts, fe/trip-list-summary.test.ts (9), e2e/dashboard-trip-summary.spec.ts (6) | New fields `destination_count`, `day_count`, `activity_count`, `route`; field named `route` not `destinations` (search index treats `destinations` as full detail). README API table updated |
| UX-MOB-03 | Complete (editor overflow not reproduced) | 37 | e2e/long-identity.spec.ts (matrix 3x3x2x2), e2e/editor-no-overflow.spec.ts (guard only) | Navbar `max-width:18ch` ellipsis + `title`; verify-email address wraps |

### PR (real-stack coverage matrix and strict fakes)

Merge hash: `54896d7`. Sandbox-validated: frontend and backend suites, the full chromium mocked suite against a built frontend; the real-stack specs typecheck and are listed but need Docker or `scripts/ci/local-real-stack.sh` and were not run on this machine.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| TEST-REAL-02 | Complete locally; Unverified on Actions | 37 | e2e/real-stack-sessions.spec.ts (14) | Session states ended by the Keycloak admin API, expired token on write, offline, two tabs, clock skew, remember me |
| TEST-REAL-03 | Complete locally; Unverified on Actions | 37 | e2e/real-stack-account.spec.ts (6) | Profile passkeys, mailed-code password change, RI-01 recovery, e-mail ping-pong pinned as a known gap (F5) |
| TEST-REAL-04 | Complete locally; Unverified on Actions | 37 | e2e/real-stack-trips.spec.ts (4) | Authorization between users, public links, share/unshare, delete |
| TEST-REAL-05 | Complete locally; Unverified on Actions | 37 | e2e/fake-strictness.spec.ts (5), all mocked specs | `docs/design/REAL-STACK-COVERAGE.md`, `scripts/ci/local-real-stack.sh`, `mail-sink.mjs`; fakes answer `599 mock_unmodelled` for unmodelled requests |
| TEST-REAL-06 | Todo | 37 | n/a | Remaining gaps of the coverage matrix (section 8 of the design page) |
| BUG-DASH-XTAB | Complete; Unverified on Actions | 37 | e2e/real-stack-sessions.spec.ts | Dashboard reloads when another tab signs in after a sign-out (`b81d63e`) |
| F1 | Open | n/a | real-stack-sessions:3 | `email_conflict` UX after account delete and re-signup |
| F2 | Open | n/a | real-stack-sessions:7 | Editor draft lost on re-login |
| F5 (ID-D01) | Open | n/a | real-stack-account:5 | Out-of-order e-mail claims; versioned attribute |
| F7 (ID-D05) | Open at the IdP | `tests/passkey-delete.test.ts`, `tests/delete-credential.tftest.hcl` | real-stack-account:1 | Last-passkey rule is the page (fresh list) plus an opt-in realm switch, UNVERIFIED; the IdP rule needs an SPI (`docs/design/PASSKEY-LAST-DELETE.md`) |
| F8 (ID-D06) | Open | n/a | real-stack-trips:2 | Unshare then share republishes the same slug |

### PR #37, Phase 37 (fake-vs-real contract tests)

Merge hash: `fba8140`. Contract specs ran green against a hand-built real stack; the new `keycloak-flow.yml` step has not run on Actions at the time of writing.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| TEST-FIDELITY-01 | Complete locally; Unverified on Actions | 37 | e2e/contract-idp (10), contract-api (6), contract-theme-snapshots (3), contract-openmeteo (3), fake-fidelity (15), `contracts/{idp,api}-fidelity.json`, `contracts/auth-flows.json` | Audit in `docs/design/TEST-FIDELITY.md` (17 findings). Fakes now built from the contracts: logout without `id_token_hint` shows a confirmation page and keeps the session on real Keycloak; wrong-code message; lat/lng numeric strings; integer ids and UUID slugs; list returns bare rows plus summary; DELETE/reorder 200; `GET /users/me` open and 201 on first call; error envelopes. Step appended last in `keycloak-flow.yml` (429 test uses ~35 of 60 per-IP trip creations) |

### PR #40, Phases 39 and 40 (maps, G7, WebKit stub, backend race, overflow guard)

Merge hash: `948c890`. PR #39 (`0711064`) carried the CI Docker pull retries (`scripts/ci/docker-pull-retry.sh`, 46 shell checks), image caches and mirror fallback for rate-limited registries (`public.ecr.aws` answered `Data limit exceeded` on every attempt for postgres).

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| MAP-GESTURE-01 | Complete (touch devices, trackpad unverified) | 39 | fe/map-gestures.test.ts (17), e2e/map-gestures.spec.ts (chromium, webkit), e2e/mobile-map-gestures.spec.ts (mobile, mobile-android, mobile-webkit), 8 city pages sweep | Plain wheel scrolls the page (hint), Ctrl/Cmd+wheel zooms, one finger scrolls and two fingers move the map, +/- buttons and keyboard; `docs/design/MAP-INTERACTION.md` (no plugin: unmaintained, 40 locales; no click-to-activate) |
| SESS-04 | Complete (fakes only) | 40 | fe/auth-recovery.test.ts (32), e2e/session-recovery.spec.ts (chromium, webkit) | G7; see `docs/design/SESSION-MANAGEMENT.md` |
| E2E-04 | Complete | 40 | e2e/session-lifecycle.spec.ts (28/28 per engine, 168/168 under load), session-recovery | Stub IdP on 8080 for WebKit (`webkitNeedsServer`), port queue 90 s |
| BACKEND-RACE-01 | Complete (real Neon not exercised) | 40 | backend/src/db/retry.test.ts, src/routes/trips-deadlock.test.ts (deterministic, two connections), errors.test.ts; 0 of 52 failures under load (was 2 of 40) | 40P01/40001 retry; deadlock after retries is 409 `concurrent_update` |
| UX-MOB-04 | Closed, not reproduced | 40 | e2e/fixtures/sideScroll.ts, real-stack journey 2, editor-no-overflow | Guard stays, defensive CSS removed |

### PR #41, Phase 38 (branded e-mails, password-change OTP, OTP ergonomics)

MAIL-02 (branded builder `backend/src/email`, `config/email-theme.json`, 17 Keycloak e-mail templates, `scripts/email-preview.mjs`), PWD-OTP-01 (`POST /api/auth/password-change/request|confirm`, migration 0012, profile dialog; nine `pwchange.*` contract cases, 35 backend integration tests, `e2e/password-change.spec.ts`), OTP-UX-01 (`otpInput.ts`, subject convention). Docs: `PASSWORD-CHANGE-OTP.md`, `OTP-ERGONOMICS.md`, `EMAIL-TEMPLATES.md`. Merge hash: `b3e64bd`. Unverified: real Gmail/Apple Mail/Outlook rendering, real Gmail SMTP, password-change UI on a real stack.

### PR #42, Phase 41 (re-authentication for kc_action=UPDATE_PASSWORD)

Merge hash: `7116c60`. CI also showed `idp-flow.spec.ts:484` failing on main itself (expired_code after the SSO cookie was dropped while the served app still ran); the enrolment helper now leaves the app first (hypothesis, green on Actions afterwards, not reproduced locally).

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| PWD-OTP-02a | Complete locally (terraform); Unverified on Actions until the PR runs | 41 | `terraform/keycloak/tests/reauth.tftest.hcl` (5 runs), `e2e/idp-reauth.spec.ts` (3, real Keycloak in `idp-flow`) | `keycloak_required_action.update_password` with `max_auth_age` from `password_change_max_auth_age` (default 120, 0..3600), `.env` `PASSWORD_CHANGE_MAX_AUTH_AGE` in `keycloak-apply.sh`; corrects the earlier claim that the action has no configuration. Re-auth is password/passkey, not the e-mail code (PWD-OTP-02b) |

### Phase 42, TRIP-DEL-01 (delete a trip)

Merge hash: `f914254` (PR #43).

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| TRIP-DEL-01 | Complete locally (chromium, mobile, mobile-android); WebKit and real devices Unverified | 42 | fe/delete-trip-dialog.test.ts (18: dialog a11y, one request on double click, 401/403/404/409/500/network, focus, notice storage), e2e/trip-delete.spec.ts (17 per project: Danger zone, cancel, Escape and focus, confirm, double click, keyboard, errors with retry, 401 without redirect, no unsaved prompt, non-owner, 390 px), spec added to `PHONE_AND_DESKTOP_SPECS` (also runs on webkit and mobile-webkit) | `frontend/src/modules/deleteTripDialog.ts`, `tripDeletedNotice.ts`, Danger zone in `tripView.ts`, `confirmDeleteTrip` in the editor shell; uses the existing `DELETE /api/trips/:tripId` and `deleteTrip()`; the dashboard reloads the list on arrival, so `tripsChanged` needed no change |

### Phase 42, PASSKEY-LAST-01 (passkey chooser)

Merge hash: `eb312e5` (PR #44). Owner request: with several passkeys on one device the login should use the last one. A relying party cannot pick a provider; it can name one credential, so the page asks for the passkey used last and falls back once to the browser's list.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| PASSKEY-LAST-01 | Complete locally (Chromium virtual authenticator); Unverified on real devices and on Actions until the PR runs | 42 | `e2e/idp-passkey-first-unit.spec.ts` (+13), `e2e/idp-passkey-first-static.spec.ts` (+2), `e2e/idp-passkey-last.spec.ts` (5, real Keycloak in `idp-flow`, Chromium; Firefox fixme), `idp-passkey-first.spec.ts` (g) | `passkey-last.js` remembers the credential id (own `localStorage` key, opaque, 180 days); `allowCredentials=[id]` on the page's own prompts, never autofill; one failure then discoverable; no-user-handle retry; cleared by "Use another account". `hints`, Signal API, `avoid_same_authenticator_register` researched and not changed: `docs/design/PASSKEY-CHOOSER.md` |

### PR (Phase 43), session audit

Merge hash: `3997901`. `docs/design/SESSION-AUDIT.md` plus four fixes: `WWW-Authenticate: Bearer` on 401 (`backend/src/middleware/auth.test.ts`), 5 s JWKS timeout and unknown `crit` rejection (two cases in the same file), service worker bypass for requests with `Authorization` (`frontend/tests/sw-authorization-bypass.test.ts`). SESS-AUDIT-01..14 listed in REQUIREMENTS.md. Verified live on a throwaway Keycloak 26.6.1 (PKCE, grants, redirect URIs, cache headers, cookies, refresh reuse, offline_access, revocation, logout); unverified items listed in section 5 of the audit.

### PR (Phase 43), sign-up throttle and registration gaps

Merge hash: `c3ed2c4`. REG-06: `backend/src/routes/signup-gate.ts` (+10 tests), `deploy/selfhost/caddy/snippets.caddy`, `deploy/selfhost/tests/signup-throttle.test.sh` (14 checks with the real Caddy snippets, backend and a real Keycloak form; run in `keycloak-flow.yml` with a SHA-256-pinned Caddy 2.10.2, checked by the lead against the release), `scripts.test.sh` 205/211. REG-07: `tests/e2e/registration-verify-edge.spec.ts` (3/3 locally on chromium against a real stack). `registration-stack.sh` writes `POSTGRES_URL` and has `restart-backend`, run after the first spec group so the 20-codes-per-hour per-IP limit is not exhausted. Owner steps: pull, `deploy.sh`, `./scripts/compose.sh restart proxy` (Caddy reads its snippets at start), optional `.env` limits, two phone checks.

### PR (Phase 43), security notices

Merge hash: `cf8733a`. PWD-NOTIFY-01/02, KC-EVENTS-01: `backend/src/auth/security-notice.ts`, `backend/src/email/security-notice.ts`, adversarial `password-change` (44 tests, +9) and `recovery` (82, +5) with a real Postgres 16, `terraform/keycloak/tests/security-notices.tftest.hcl` (terraform test 73), `scripts.test.sh` 217, `tests/e2e/idp-security-notices.spec.ts` on a real Keycloak 26.6.1. Unverified: the spec on Actions with real Mailpit, `terraform apply` of `keycloak_realm_events` against a real realm, Gmail/Outlook rendering, the full backend suite after the merge. Owner steps: pull, rebuild Keycloak (the compose file sets `KC_SPI_EVENTS_LISTENER__EMAIL__INCLUDE_EVENTS`) BEFORE `keycloak-apply.sh`, `SECURITY_NOTICE_EMAILS=false` opts out.

### PR (Phase 44), session and IAM fixes round 2

Merge hash: `2c4c64d`. SESS-AUDIT-01 (rotation default on, `e2e/idp-session-hardening.spec.ts`), -02 (no optional scopes, `invalid_scope`), -03 (recovery ends all sessions), -08, -09 (`frontend/src/auth/clientState.ts`), -12, -13, RI-01 (migration 0013 `users.tokens_valid_after`, 401 `token_revoked`), IAM-B01 and IAM-B05. Verified on a fresh Keycloak 26.6.1, real backend and Postgres, chromium; firefox and the CI run are the open evidence.

### PR (Phase 44), restore safety, service worker and widget timeouts

Merge hash: `b9a0793`. OPS-01..04: `restore.sh` no longer depends on backup rotation and fails loudly, `backup.sh`, `deploy/selfhost/tests/scripts.test.sh` (275 checks against a stateful fake docker), `docs/SELF-HOSTING.md`. IR-01/IR-02: `frontend/public/sw.js`, `frontend/tests/sw-lifecycle.test.ts`. IR-05/AQ-03: `frontend/src/modules/boundedFetch.ts`, `geocoder.ts`, `widgets.ts`, `frontend/tests/widgets-timeout.test.ts`. Not run: the restore round trip against real Postgres.

### PR (Phase 44), CSP without unsafe-inline, dialogs, map fallback, password checklist

Merge hash: `392ec53`. SESS-AUDIT-05: `frontend/vite-plugins/cspPlugin` (hash, no inline handlers), `frontend/src/pages/landingHero.ts`, `tests/e2e/csp.spec.ts` (14 pages under enforcement). UX-01: `frontend/src/modules/modalFocus.ts`, `tests/e2e/trip-create-dialog-a11y.spec.ts`. UX-02: `frontend/src/modules/mapLoadError.ts`, `tests/e2e/map-chunk-failure.spec.ts`. AQ-02: `frontend/src/modules/passwordRules.ts`, `frontend/tests/password-policy-contract.test.ts`, case in `tests/e2e/password-change.spec.ts`. The agent's own service worker and widget timeout commits duplicated the restore branch's and were dropped in favour of the already merged versions. E2E ran on mocked Keycloak and API only; webkit not run locally.

### PR (Phase 44), Keycloak 26.8.1 upgrade

Merge hash: `00c13a1`. INFRA-KC-UPGRADE-01: image tag 26.6.1 to 26.8.1 in the four Dockerfiles/compose files and `scripts/ci/keycloak-flow.sh`, `keycloak/themes/japan-trip/login/webauthn-register.ftl` (enrolment broke on 26.7+, 17 live specs), `docs/design/KEYCLOAK-UPGRADE.md`, runbook in `docs/SELF-HOSTING.md`. Rehearsed on real distributions: fresh install, H2 and PostgreSQL 16 in-place upgrades with pre-upgrade passkeys, dump restore on 26.6.1. Not verified locally: Docker image build, e-mail flows, STARTTLS, Firefox. Owner authorised the merge on 2026-10-16 conditional on CI being green.

### PR (Phase 44), CI and supply-chain hardening

Merge hash: `a0d0e2f`. CI-01/CI-02: `.github/workflows/deploy-frontend.yml` (secrets-scan, build, deploy jobs; `configure-pages` dropped, its outputs were unused). CI-03: `.github/dependabot.yml`. Dependencies: `backend/package.json`, `frontend/package.json`, `package-lock.json`. Tests: `frontend/tests/workflows.test.ts`, `frontend/tests/supply-chain.test.ts`. Not run locally: backend vitest (needs Postgres) and a real Actions deploy; the first deploy after this merge is the real test of the split workflow.

### PR (Phase 44), Keycloak language follows the browser

Merge hash: `d4d0954`. KC-I18N-01: `terraform/keycloak/main.tf` (`internationalization`), `terraform/keycloak/tests/i18n.tftest.hcl`, login theme without the language dropdown (`template.ftl`, `theme.properties`, `login.css`), `tests/e2e/idp-i18n.spec.ts` (real Keycloak + Mailpit), `tests/e2e/idp-i18n-static.spec.ts`, `docs/design/I18N.md`. Verified on Keycloak 26.6.1 locally; the CI run on 26.8.1 is the first on the pinned version.


### PR (Phase 45), Main green again after the v4.0 backlog and PR #66

Merge hash: `54cf3d7`. Defects found while reviewing what had reached main without a PR: `/api/suggestions` and `/api/place-info` had no verified-e-mail gate or rate limit (now as `/api/geocode`), the suggestions cache was unbounded and cached failures, the city view read other field names than the backend returns, the editor swallowed an end date before the start, and `trip.html` / `trip-edit.html` read `tripId` before the login callback restored it. Tests: `backend/tests/adversarial/place-lookups.test.ts`, `tests/e2e/auth-return-to.spec.ts` (owner view), `tests/e2e/idp-config.spec.ts` (owner admin guard, enrol button). The passkey enrol button now starts disabled until its handler exists (`webauthn-register.ftl`).

### PR (Phase 46), Passkey click readiness and Dependabot scope

Merge hash: `8ea7ae1`. `clickWhenReady` in `idp-flow.spec.ts` for Keycloak's own passkey page (its handler comes from a module script); Dependabot: npm only on `/` and `/tests`, no semver-major, no Keycloak/Postgres majors; stale `frontend/package-lock.json` removed (the root lockfile is the only one).

### PR (Phase 46), Destinations chronological, dates suggested after the latest end

Merge hash: `443bcac`. Argentina trip saved out of date order: Merlo was suggested the dates of the last array element and the API refused the overlap. `suggestDestinationDates` now uses the latest end across all stops and stays inside the trip; `normalizeTrip` and `EditorStore` keep stops chronological and save the renumbered `order_index`; the add sub-form validates overlap, trip bounds and end before start inline (`#dest-add-error`) before adding (`frontend/src/pages/trip-edit/{model,store,views/routeView}.ts`). Tests: `frontend/tests/trip-edit-model.test.ts`, `trip-edit-store.test.ts`, `tests/e2e/trip-edit-destination-dates.spec.ts`. Follow-ups in the same change: one comparator (`frontend/src/modules/destinationOrder.ts`) used by the editor and by `tripDetail.ts`, `tripAdapter.ts`, `tripView.ts`, `tripEntries.ts` (`frontend/tests/destination-order.test.ts`); `cityView.ts` uses `findDestinationOverlap`; stops with dates lose the drag handle and up/down arrows (only undated stops, which stay last, can be moved by hand; `EditorStore.moveDestination` enforces it); the Edit days button uses an inline SVG instead of an emoji.

### PR (Phase 47), Square corners, no emojis, today widgets (owner UI standards)

Merge hash: `443bcac`. UI-STD-01: no rounded corner anywhere (`frontend/src/styles/main.css`, `trip-edit.css`, `searchBarStyles.ts`, Leaflet chrome overridden), guard `frontend/tests/ui-square-corners.test.ts`. UI-STD-02: no emojis (`frontend/src/modules/ruleIcon.ts` replaces the checklist glyphs in `passwordChangeDialog.ts` and `recoverView.ts`, `mapGestures.ts` says Cmd, `main.ts` log), guard `frontend/tests/ui-no-emoji.test.ts`. UX-WIDGET-01: `frontend/src/pages/dashboard.ts` (escaped names, classes instead of `style=`) and the `.today-*` rules. Also fixed in the v4.0 validation: the unstyled date sub-form of the route view, suggestion cards without picture showing alt text, the place-info link in the browser's default blue. Evidence: `tests/e2e/ui-visual-rules.spec.ts`, `docs/design/ui-validation-2026-10/`. Not done: WebKit/Firefox, a real phone; the route-view emoji button belongs to the route-view rework.

### PR (Phase 47), Owner console admin in the master realm and open sign-up without reCAPTCHA

Merge hash: `3ba83e3`. OWNER-ADMIN-01: `keycloak_user.owner_admin` in the master realm with the realm role `admin` (replaces the japan-trip realm-admin variant), `OWNER_ADMIN_*` in `.env` wired through `keycloak-apply.sh` (password only in `TF_VAR_owner_admin_password`, state 700/600, bootstrap `admin` left alone), SETUP.md Railway/Nginx text replaced by a pointer. REG-08: stale "plan guard requires reCAPTCHA" comments fixed; tftest, shell tests and docs show sign-up works with no captcha keys.

### PR (Phase 48), Smoke test of the live self-hosted site

Merge hash: `3ba83e3`. OPS-05: `deploy/selfhost/scripts/smoke.sh`, hooks in `update.sh` (exit 1 on failure, never rolls back) and `deploy.sh` (warns), `deploy/selfhost/tests/smoke-fake-server.py` and the smoke block of `deploy/selfhost/tests/scripts.test.sh`, `docs/SELF-HOSTING.md` "Smoke test". Unverified against the real server: Pages `X-Content-Type-Options`, the real Keycloak 26 error page wording, step 6 with the real realm.

### PR (Phase 47), Autofill audit and the Signal API

Merge hash: `d0b07e5`. Owner questions: is autofill on at login, and can the site make the device forget a passkey deleted from the account. Audit table, Signal API feasibility and what was and was not built: `docs/design/PASSKEY-SIGNAL.md`.

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| AUTOFILL-01 | Complete locally (static + mocked); Unverified on real devices | 47 | `e2e/idp-autofill-static.spec.ts` (13), `e2e/idp-passkey-first-render.spec.ts` (+5: no race between modal and conditional requests), `fe/autofill-attributes.test.ts` (10) | Audit of every login, recovery, verification and code field; gaps fixed: hidden `autocomplete=username` on the password step, `passwordrules` and the account on the new-password forms of recover and the change-password dialog; all pinned |
| PASSKEY-SIGNAL-01 | Complete locally (stubs); Unverified on real Keycloak and devices. `signalAllAcceptedCredentials` not built (origin, id encoding, lockout risk) | 47 | `e2e/idp-passkey-signal-unit.spec.ts` (24) | `signalUnknownCredential` when Keycloak answers `webauthn-error-user-not-found` for the passkey this tab just posted; feature-detected, swallowed, fire and forget |

### PR (Phase 49), News and Events back on the trip city view, full destination tab names

Merge hash: `3ebf06c`. UX-FEED-01. What the demo does: `frontend/src/modules/widgets.ts` `loadDynamicData` reads the Google News RSS search feed from the browser through two public CORS proxies (`api.allorigins.win`, then `corsproxy.io`), parses it with `DOMParser`, 4 items; the CSP `connect-src` and the service worker's network-only list name both proxies. Why the trips lost them: `trip.html` / `tripDetail.ts` only ever had the Open-Meteo weather card (UX-TRIP-03 said "News widget not added"); nothing was removed. A browser cannot read news.google.com directly (no CORS headers), and the proxies are third parties we do not control: corsproxy.io answered 403 to a request carrying a production-looking Origin when tried from this sandbox (its free tier is for localhost), allorigins is a community service. So the demo's news/events are likely empty or an error in production; not verified from a real browser, and the demo is left unchanged. Fix for trips: `backend/src/routes/city-feed.ts` (authenticated proxy, `POLICIES.cityFeedPerIp/PerUser`, news `<city> <country>`, events `<city> events OR festival OR concert`, canonical `hl/gl/ceid` per language because Google 302-redirects any other triple and the fetch refuses redirects, DOCTYPE refused, 512 KB cap, 6 s timeout, 30 min bounded cache); `frontend/src/modules/cityFeed.ts` + `trip.html` section `#trip-feed` + `tripDetail.ts` wiring (client `getCityFeed` gained an abort `signal`). The Google item links are kept as Google redirect links (not resolved). Signed-out viewers of a shared link get no cards. UX-TABS-01: the B2 rule capped `.dest-tab` at 160px with an ellipsis; now it wraps. Tests: `backend/tests/adversarial/city-feed.test.ts` (84), `frontend/tests/city-feed.test.ts` (42), `tests/e2e/trip-city-feed.spec.ts` (19), `tests/e2e/trip-dest-tabs.spec.ts` (9), fakes in `tests/e2e/fixtures/mockCityFeed.ts` (mockApi and mockTripStore). Data quality: Google News search for a small town can be noisy or empty; "events" are news items, not a calendar; a better source needs a keyed API (Ticketmaster, Eventbrite) and is not implemented. Google's feed copyright line says personal, non-commercial use; a commercial deployment should replace this source. Unverified: the real-stack specs (they now also trigger real /city-feed calls), a real phone, WebKit/Firefox.

### PR (Phase 49), Frontend on the same origin as the API and Keycloak

Merge hash: `a0e9cf4`. Owner decision: move the frontend from GitHub Pages to the server so the session check is first-party (Safari/ITP). Phase 1 only (hosting); no backend-for-frontend, tokens stay in memory. Design and security delta: `docs/design/FRONTEND-SAME-ORIGIN.md`; operator section: `docs/SELF-HOSTING.md` "Hosting the frontend on this server". Next step, not built: the real-stack sessions specs on one origin (`scripts/ci/local-real-stack.sh` and `keycloak-flow.sh` run Keycloak at `/` on its own port and the frontend on `:5173`; they need Keycloak under `/auth` behind the same Caddy, with the realm applied for that origin).

| ID | Status | Phase | Tests | Summary |
|----|--------|-------|-------|---------|
| HOST-FE-01 | Complete locally (unit, real Caddy, mocked e2e, stubs); Unverified on a real `deploy.sh` (Docker image build, Funnel, real Keycloak behind `/auth`) and on a phone | 49 | `fe/same-origin-hosting.test.ts` (39), `fe/workflows.test.ts` (+6), `terraform/keycloak/tests/frontend-origins.tftest.hcl` (13), `deploy/selfhost/tests/scripts.test.sh` (+125), `deploy/selfhost/tests/frontend-static.test.sh` (91, real Caddy), CI job `e2e-selfhost` (csp, auth, auth-return-to, pwa, qa-sw: 54 passed locally), backend `email/security-notice.test.ts`, `node/config.test.ts` | `FRONTEND_MODE=pages|selfhost`; Vite `VITE_BASE`; root-relative `/api` and `/auth`; proxy image with the build; Caddy `frontend-selfhost.caddy`; `extra_app_urls` / `FRONTEND_ORIGIN_EXTRA` / `FRONTEND_PAGES_ALSO`; `APP_BASE_PATH`; service worker out of `/api` and `/auth`; deploy/update/status/smoke |

### PR (Phase 49), Home after session recovery, quieter session check, architecture decision

Merge hash: `fa0d04f`. UX-HOME-01: `landing.ts` reads `?home` when the auth answer arrives (the prompt=none round trip returns to the bare page and auth restores the marker just before answering), `auth/homeIntent.ts`, demo link of the empty dashboard, rule recorded as G9 in `docs/design/SESSION-MANAGEMENT.md`. UX-SESS-02: `AUTH_PENDING_DELAY_MS` in `authStatusUI.ts`, dashboard placeholders from the session hint, `crossTab.ts` closes the channel on `pagehide`, section 8 of SESSION-MANAGEMENT.md (why the check exists), `authLatencyMs` in `e2e/fixtures/mockSessionIdp.ts`. ARCH-SESS-01: `docs/design/SESSION-ARCHITECTURE-DECISION.md`, proposed. Unverified: real Safari/ITP private window, real Keycloak, real bfcache restore, real-network timings.

### PR (Phase 49), Trip countries, scoped place searches, suggestions rules, Maps place links

Merge hash: `d9dfc0a`. TRIP-CTRY-01: migration `backend/src/db/migrations/0014_trip_countries.sql` (`trips.countries text[] NOT NULL DEFAULT '{}'`), `schema.ts`, `schema-guard.ts` (`column trips.countries`), `tripCountries` in `backend/src/validation/schemas.ts`, `contracts/api-fidelity.json`, `frontend/src/data/countries.ts`, `frontend/src/modules/countries.ts`, `frontend/src/pages/trip-edit/ui/countryPicker.ts`, `views/tripView.ts`, `trip.html`. SEARCH-SCOPE-01: `backend/src/routes/geocode.ts` (`countrycodes`, `viewbox`, `bounded`), `frontend/src/modules/placeScope.ts`, `geocoder.ts`, `pages/trip-edit/placeSearch.ts`, `views/routeView.ts`, `views/cityView.ts`. SUGG-01: `frontend/src/modules/suggestions.ts`, `views/cityView.ts`. MAPS-LINK-01: `frontend/src/modules/mapsLink.ts`, `pages/tripDetail.ts`, `pages/trip-edit/previewModel.ts`. F6 dropped by owner decision: `/api/place-info`, its panel, CSS and tests removed; `/api/suggestions` kept (cost of Google Places, poor value of Wikipedia). Tests: `backend/src/routes/trips.test.ts`, `backend/src/validation/schemas.test.ts`, `backend/src/db/{migrations,schema-guard}.test.ts`, `backend/tests/adversarial/{geocode,input-fuzz,place-lookups}.test.ts`, `frontend/tests/{countries,placeScope,suggestions,mapsLink,trip-edit-countryPicker,trip-edit-scope-views}.test.ts`, `tests/e2e/trip-edit-scope.spec.ts`. Design and the Places API cost note: `docs/design/PLACE-SCOPE-AND-LINKS.md`. Not verified here: migration 0014 on the production database, real Nominatim and Wikidata answers, WebKit and a real phone.

### PR (Phase 49), Keycloak admin console from the tailnet (on by default, fail-safe)

Merge hash: `c1a618a`. OWNER-ADMIN-02: `KC_ADMIN_VIA_TAILSCALE` / `KC_ADMIN_TAILSCALE_LOGIN` (default ON; no login = console closed with a WARN, unsupported host mode = off with a WARN; `false` switches it off) validated in `deploy/selfhost/scripts/lib/common.sh`, generated Caddy fragment `caddy/generated/kc-admin.caddy` imported by `caddy/snippets.caddy`, `Tailscale-*` headers stripped on the backend and Keycloak routes, `KC_HOSTNAME_ADMIN` = public URL when on, smoke ON/OFF (`smoke.sh`, fault flags `kc_gated`, `spoof_accepted`, `gate_denies_owner` in `smoke-fake-server.py`), docs/SELF-HOSTING.md "Admin console" rewritten (the SSH tunnel does not work for the browser console; `kcadm.sh` fallback). SETUP.md and the OWNER-ADMIN-01 / BACKLOG-V4 I1 wording corrected. Unverified against a live Tailscale until the owner runs: `KC_ADMIN_VIA_TAILSCALE=true KC_ADMIN_TAILSCALE_LOGIN=<login> PUBLIC_HOST=<host> ./scripts/smoke.sh --public-only` from outside the tailnet.
