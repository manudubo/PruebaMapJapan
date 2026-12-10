# Next steps: where the repo stands and how to continue

Written 2026-10-22, status rewritten 2026-10-23, so any session can resume without the conversation. Read this first, then `ROADMAP.md`,
`REQUIREMENTS.md` and `phases/TRACEABILITY.md`. Update the **Status** table and **Order of work** whenever a
step finishes (one small commit).

> **Alignment note, 2026-12-06.** This file predates the work of November: v2 "Editorial Minimal" and the v3 trip page (PRs #128 to #204, `docs/design/ux-redesign-v2/`, `ux-redesign-v3/`), the TPlan brand and Keycloak theme `japan-trip-v3` (live in production), the continuous QA bot (`docs/qa-reports/`) and the account deletion flow (verified end to end in production on 2026-12-06). Open and next: the UX v4 sweep in `docs/design/ux-redesign-v4/` (`00-research-and-audit.md`, `01-production-findings.md`). Session validation per page is run by another session and is not tracked here. Treat the table below as the 2026-11-01 snapshot.

## 1. What this is
Multi-page PWA travel itinerary (Vite + TypeScript, Leaflet), Hono + Drizzle + Postgres backend, Keycloak 26.8.1
realm managed by Terraform. The self-host kit (`deploy/selfhost`, repo at `~/travelmap` on the owner's server
`legion-server`, behind Tailscale Funnel) runs the backend, Keycloak, Postgres and, since 2026-10-23, the frontend on
the same origin; GitHub Pages (`/PruebaMapJapan/`) is only a fallback with an old build. Standards: `CLAUDE.md` (Google eng-practices; square corners; no emojis).

## 2. Status (2026-11-01)

| Area | State |
|---|---|
| main | `43c0e50` (#127). PRs #67 to #127 are merged. Since 2026-10-24: the v4.1 identity and observability batches, ACC-01 account export and deletion (#113), the v4.2 features (#117: transit legs, budget, collaborators, AI planner, calendar feed, offline trip, move between days), the i18n work (#112, #115, #116, #122 to #124, #126), the shared-ports CI lock (#118), parallel backend tests (#120), the danger colour contrast (#125) and the export format 2 (#127). |
| CI cost and runners | GitHub Actions minutes are exhausted and the owner will **not pay**. CI runs on **two self-hosted runners on legion-server** (`docs/SELF-HOSTED-RUNNER.md`): heavy lane `RUNNER` (label `travelmap-ci`: e2e*, `idp-flow`), light lane `RUNNER_LIGHT` (label `travelmap-light`: everything else). Switching back and forth is by those two repository variables (`docs/CI-COST.md`). A full push takes about 29 min on the server (44 on GitHub-hosted). Change gating (`scripts/ci/changed-paths.sh`) keeps a docs-only PR at the light jobs (about 11 min). |
| Frontend on the server | **Activated and validated by the owner on 2026-10-23** (`FRONTEND_MODE=selfhost`, merged in #81): login and the session check work on the same origin; Pages stays as a fallback with an old build (rollback `FRONTEND_MODE=pages`, `docs/design/FRONTEND-SAME-ORIGIN.md`). Not built: the real-stack sessions specs on one origin (`scripts/ci/local-real-stack.sh` and `keycloak-flow.sh` still run Keycloak at `/` on its own port). Measured cost of Funnel: see section 5. |
| Server database | 21 migrations in the repo (0017 account deletion, 0018 transits, 0019 budget, 0020 collaborators, 0021 calendar feeds). The owner validated up to 0017 on 2026-10-29; apply the rest with `update.sh` (it migrates). |
| Admin console gate | ON with the owner's login (`KC_ADMIN_VIA_TAILSCALE=true`). External forged-header test PASSED from outside the tailnet (404 without the header and with a forged one); the console opens from a tailnet device and the admin password was rotated. |
| Dependabot | Open: #92 (13 npm packages, including `@hono/zod-validator` 0.4.3 to 0.9.1 and `esbuild` 0.25 to 0.28; tried locally 2026-10-23: typecheck, 2782 frontend and 2714 backend tests and the builds pass, Playwright stays at 1.60.0; its only red job is an `idp-flow` run that died on 'Postgres did not start', to be re-run once). #91 is closed: its Mailpit part landed in #96, its cloudflared part (2025.9.1 to 2026.10.2, 2026.10.3 exists) waits for a test on the server (`INGRESS=cloudflared`, look for 'Registered tunnel connection', roll back with `CLOUDFLARED_IMAGE`; commit `fcac515` of the sandbox branch `worktree-agent-a5a9fd9ca1c9195ea`, not pushed). Playwright 1.64.1 is NOT merged and Dependabot is told to skip `@playwright/test >= 1.61.0` (`.github/dependabot.yml`, guarded by a test): `tests/e2e/idp-passkey-last.spec.ts` (3 tests, Chromium virtual authenticator) fails every time on the CI host with 1.64.1 and passes with 1.60.0, CONFIRMED to be the version, not the load (details in `docs/SELF-HOSTED-RUNNER.md`). Unknown: whether Playwright's CDP handling or its Chromium is to blame, and which of 1.61 to 1.63 introduced it; re-test a newer release (spec alone, fresh Keycloak, as `gh-runner` with the CI environment) before lifting the rule. |
| CI stability | Runner stop at 05:10 UTC on 2026-10-23: CONFIRMED, `unattended-upgrade` (zlib1g) then `needrestart` restarted both runner units and killed a running job; the kit writes `50-travelmap-runner.conf` (#88; whether it prevents the restart shows at the next library upgrade the runners use). No OOM, no orphan processes or port clashes in the failure windows. `idp-flow` failed 4 of 8 runs that day with different tests; the windows at 00:52 and 03:25 UTC are not determinable (the `_diag` logs were lost in the 05:10 restart; `diag-keep` now preserves them). #88 makes the sign-up probe retry and the `email-verify/request` assertions report status and body. |
| Open bugs | the real-stack findings F1, F2, F7, F8 (CLOCK-SKEW-01 and F5 were closed on 2026-11-07) in `REQUIREMENTS.md` (account re-signup `email_conflict`, editor draft lost on re-login, out-of-order e-mail claims, last-passkey rule only in the page, re-share republishes the slug). |
| Language | Spanish is **on** in every build (2026-11-05; every page is translated, including `privacy.html`). A browser set to `es` sees Spanish, the rest English. Rollback: build with `VITE_SPANISH_UI=false`. Open: the owner reads `frontend/src/i18n/catalog/es/` and approves the privacy text, then the language selector and `ui_locales` (`docs/design/I18N-APP.md`, "Switch-on"). |
| CI speed | The browser jobs share fixed ports (:5173, :8080, :1025, :8787), so `scripts/ci/port-lock.sh` serialises them across both runners; `test-backend` runs on 2 workers with one database each (`BACKEND_TEST_WORKERS`, default `min(4, cores)` locally); the wait for the single heavy runner is most of a PR's wall time (about 25 minutes of browser jobs in a row). Not decided: running the full webkit and mobile suites only on main and nightly. |
| Archived work | The boosted-navigation commits (city pages only) are kept as `docs/design/archive/boosted-navigation.patch` (apply with `git am --3way`; written against `d9dfc0a`, expect conflicts). The local branch `worktree-agent-a3b590b30d61118f1` in the original sandbox is no longer the only copy. |

## 3. Open items (order of work)
Only what is really open; what was done (lanes, server update, Dependabot #57 and #65, navbar link titles, frontend on the server) is in section 2 and `phases/TRACEABILITY.md`.

**Decisions and design**
1. **Session validation on every page** (the owner's pain: "checking session" on each navigation). Same-origin hosting is done; decide whether anything more is needed: the mountable-views refactor (option B in `docs/design/SESSION-ARCHITECTURE-DECISION.md`) and **E3: evaluate Qwik** (done: `docs/design/QWIK-EVALUATION.md`, recommendation no-go to migrate; the optional one-day spike is not built). Decide with real-device measurements of the session check before starting B, to avoid doing the work twice. The boosted-navigation work is only worth merging together with that refactor; it is archived as a patch in `docs/design/archive/`.
2. ~~F7 not-started case~~ done (`modules/todayCard.ts`, `tests/today-card.test.ts`).
3. Owner decisions pending: remember-me lengths (UX-SESS-01, opt-in `REMEMBER_ME=true`), the product items F1/F2/F8 above, and whether the Neon smoke test S4 (`qa/NEON-SMOKE-CHECKLIST.md`) is obsolete now that the backend runs on the owner's server (probably; owner to confirm).

**Server and owner actions**
4. Real-device and real-service checks nobody has run: a real passkey on the `.ts.net` relying party on a phone (REG-01), real Gmail delivery of OTP and Keycloak mail, the client IP seen behind the real Funnel (`stack-e2e.sh xff`, `TRUSTED_PROXY_HOPS=2`, SEC-17), real sign-up from mobile data, passkey on the iPhone, WebKit and Firefox for the newer specs.
5. Confirm on the server: Keycloak runs 26.8.1 (runbook in `docs/SELF-HOSTING.md`); `import.sh --remove-stale-flows` was run on the real realm (KC-01); the leaked `japan-trip-worker` secret was rotated (DEP-02, owner action).
6. **Post-window verification**: DONE on 2026-10-27 (`~/bin/post-window-check.sh`). At 05:10 UTC `unattended-upgrade` upgraded `libbrotli1`; 3 other services were restarted and 0 runners, so the needrestart override WORKS. `docker-tidy` skipped (tidied less than 6 days ago), no reboot needed (up 19 days), `status.sh` all green. Nothing left to check; run the script again after any future library upgrade the runners use.
7. **MacBook check of the `smoke.sh` macOS fix** (#95): `./scripts/smoke.sh --public-only` from a clone of the current repo with `FRONTEND_MODE=selfhost`, Tailscale off.
7b. **Master-realm passkeys** (#100, #102): DONE on the server on 2026-10-24 (applied, first passkey registered). Open: register a second passkey on another device; keep the rollback in `docs/SELF-HOSTING.md` ("Passkey for the console").
8. The unpushed local commit in `~/homelab` on the server: push it or drop it.
9. The first Pages/Workers deploy after the monthly minutes reset is the first real test of the Actions majors (#86); watch it, and check that the deploy workflows pass again.
10. GitHub repository settings (owner): `main` has no branch protection or ruleset, secret scanning, push protection and Dependabot security updates are off.

**Housekeeping**
11. Remote branches to delete (owner decision where noted): `claude/modest-hopper-h1xz83` (content already on `main` as #66; decision pending), `server/runner-kit` (merged in #95), the Dependabot branch of the closed #79. Keep `Backup` and `backup/2026-07-22` (decision pending).
12. Dependabot: #92 (re-run its red `idp-flow` once, then merge if green); cloudflared after the server test (section 2).
13. Smaller items: CLOCK-SKEW-01, `signalAllAcceptedCredentials` (not built), real-stack job on one origin, owner-side Firefox/WebKit checks.

## 4. Decisions already taken by the owner (do not re-litigate)
- Google Places is dropped (cost). Registration is open without reCAPTCHA (verified by the smoke test).
- Admin console only through Tailscale, ON by default and fail-closed. The Home Assistant on Funnel :8443 is
  intentional; do not flag it again.
- Move the frontend to the server (same origin) as phase 1 of the hosting change.
- No paid GitHub Actions: use the self-hosted runner. Do not suggest paying.
- Merge PRs (squash) once CI is green; never merge red; never `ALLOW_DESTROY=1` without explicit instruction.
- Host policies (unattended-upgrades and its automatic reboot, apt, system timers, sysstat, journald, firewall, Tailscale/Funnel, Docker daemon, the production stack) are the owner's call: change them only on an explicit order. On 2026-10-23 the owner approved, through the server session, two changes: the automatic reboot moved from 05:30 to 09:30 UTC and sysstat sampling to 1 minute (`~/propuestas/CAMBIOS-SERVIDOR.md` on the server lists every change with its revert). Anything else still needs an order. A kernel update reboots the server at 09:30 UTC and kills a running job; the runners come back by themselves.
- The owner writes secrets in `.env` himself; never print or request them in chat (a registration token pasted in
  chat must be treated as burned).

## 5. How to work here (lessons paid for in this project)
**Git / PRs**
- Develop on the designated branch (`claude/focused-lovelace-cryssy`); push with
  `git push --force-with-lease origin <local>:claude/focused-lovelace-cryssy`. After a squash merge, reset onto
  `origin/main`. Commits: imperative first line + WHY, with the trailers from the session reminder.
- Open PRs as **draft**, verify locally, mark ready once (every push to a PR costs a full CI run). Exception on
  purpose: a **docs-only** PR is opened ready for review, because the change gating then runs only the light jobs
  (about 11 min) once, while a draft would need a full manual dispatch (about 44 min); this is not a violation of
  "draft first" (`docs/CI-COST.md`).
- The CI has `concurrency: cancel-in-progress` for PRs: **never re-run a run of an old commit** and never push or
  restart the runner while important jobs are running; both cancel the current run.

**Self-hosted runner (legion-server, Ubuntu 26.04, kernel 7.0, systemd 259)**
- Service `travelmap-runner.service`, user `gh-runner`, rootless Docker. Kit: `deploy/selfhost/runner/`
  (`install.sh`, `playwright-deps.sh`, `ci-tools.sh`). `install.sh` is idempotent; registering needs a fresh
  `RUNNER_TOKEN` (one use, one hour). Pass it as `sudo env RUNNER_TOKEN=...` (plain `sudo -E` drops it).
- Measured traps, each pinned by a test: `RestrictSUIDSGID` and `InaccessiblePaths` in the unit break file creation
  (ENOSYS) so checkout fails; `KillMode=process` left the old Listener alive after restarts (so no unit fix ever
  applied) and is now `control-group`; Playwright 1.60 has no Ubuntu 26.04 build (`PLAYWRIGHT_HOST_PLATFORM_OVERRIDE`
  and renamed apt packages are handled by the kit); Chrome needs `--no-sandbox` (AppArmor user namespaces); the
  host needs java and pg_dump 16 (`ci-tools.sh`, PostgreSQL apt repo, key fingerprint verified, low pin); WebKit needs ICU 74 and libxml2.so.2 from 24.04 (`webkit-compat-libs.sh`, private dir registered with `ldconfig`; `LD_LIBRARY_PATH` does not work: WebKit's launcher overrides it).
- Do not `systemctl restart` the runner while a job runs (it cancels the job).
- GitHub's per-minute charge for self-hosted runners was announced and postponed (see `docs/CI-COST.md`); re-check it.

- Frontend served from the server: the Funnel adds ~610 ms of TLS handshake plus ~300 ms to the first byte per new connection (measured from the server: Funnel ~1.2 s per request, GitHub Pages ~22 ms, origin <1 ms), and nothing in the origin reduces it; reused HTTP/2 connections are ~0.2 s. Options if it matters: static files from Pages, a CDN, or an own domain with Cloudflare Tunnel (the domain costs money). Renaming the machine in Tailscale is free but changes the issuer (sessions and passkeys are lost).

**Reading CI cheaply**
- `pull_request_read get_check_runs` (PR 77) is compact. `list_workflow_runs` is huge: always pass a small
  `per_page`. `get_job_logs` with `return_content` is dominated by Postgres container logs for backend jobs: call
  it **without** `return_content`, take `logs_url`, `curl` it into the scratchpad and `grep` (works from this sandbox).

**Sandbox quirks**
- No Docker daemon; real Caddy 2.11 binary for shell tests; Postgres via `service postgresql start`
  (postgres/postgres). `pkill -f` with a pattern that appears in your own command kills your shell. Playwright
  locally reuses whatever listens on 5173: use a unique port. No SSH to the server from here: server steps are given
  to the owner as copy-paste blocks (or a prompt for Claude running on the server).

**Testing principles**: run against the real stack where possible (real Keycloak + backend + Postgres), heavy edge
cases, no fixed `waitForTimeout`, strict fakes answer 599 `mock_unmodelled`. Always
`npm run typecheck && npm run test:run` (frontend) before committing; kit tests: `bash deploy/selfhost/tests/*.test.sh`.

## 6. Where things live
`CLAUDE.md` rules; `docs/CI-COST.md`, `docs/SELF-HOSTED-RUNNER.md`, `docs/SELF-HOSTING.md`, `docs/design/*`;
`scripts/ci/` (changed-paths gating, registration/keycloak flow scripts); `deploy/selfhost/` (kit, tests, runner);
`.github/workflows/` (ci, security, keycloak-flow, deploys); `.planning/` (this file, ROADMAP, REQUIREMENTS,
phases/TRACEABILITY, where each PR section carries its squash-merge hash).
