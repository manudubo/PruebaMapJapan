# Next steps: where the repo stands and how to continue

Written 2026-10-22 so any session can resume without the conversation. Read this first, then `ROADMAP.md`,
`REQUIREMENTS.md` and `phases/TRACEABILITY.md`. Update the **Status** table and **Order of work** whenever a
step finishes (one small commit).

## 1. What this is
Multi-page PWA travel itinerary (Vite + TypeScript, Leaflet), Hono + Drizzle + Postgres backend, Keycloak 26.8.1
realm managed by Terraform. Frontend today on GitHub Pages (`/PruebaMapJapan/`); the self-host kit
(`deploy/selfhost`, repo at `~/travelmap` on the owner's server `legion-server`, behind Tailscale Funnel) runs the
backend, Keycloak and Postgres. Standards: `CLAUDE.md` (Google eng-practices; square corners; no emojis).

## 2. Status (2026-10-22)

| Area | State |
|---|---|
| main | `8c4fe79` (PRs #67 to #88 merged: #83 service worker `Vary` fix, #85 Caddy 2.11, #86 Actions majors; #81 = frontend served by the server, #78 = runner lanes; #77 = self-hosted runner + CI cost + tailnet admin console, all 15 checks green on the runner). Deploys of #76/#77 to Pages/Workers are pending: the deploy workflows stay on GitHub-hosted runners and those minutes are exhausted (free allowance resets monthly; the real fix is serving the frontend from the server, step 4). |
| CI cost | GitHub Actions minutes are exhausted and the owner will **not pay**. CI now runs on a **self-hosted runner on legion-server** (`docs/SELF-HOSTED-RUNNER.md`, repo variable `RUNNER`). Cost controls in `docs/CI-COST.md`. |
| Lanes | Merged (#78, `ae517d9`): two runners (heavy `RUNNER` label `travelmap-ci`, light `RUNNER_LIGHT` label `travelmap-light`), WebKit libraries via `ldconfig`, 3 Playwright workers, npm cache off on self-hosted. Measured on the server: a full push about 29 min (was about 44); the first pushes after the merge queue behind Dependabot runs on the heavy runner. |
| CI on the runner | All jobs green on the final commit of #78 (ci, security, keycloak-flow). One intermittent failure seen in `idp-flow` (a single 5 s availability probe timed out); the probes now retry (this PR). |
| Frontend on the server | Merged (#81, `a0e9cf4`): `FRONTEND_MODE=pages\|selfhost`, Caddy serves the built frontend on the same origin, job `e2e-selfhost` on the heavy runner; all CI green. **Not yet activated on the server** (default stays `pages`): owner steps in `docs/design/FRONTEND-SAME-ORIGIN.md` (set `FRONTEND_ORIGIN_EXTRA`, `keycloak-apply.sh`, `FRONTEND_MODE=selfhost`, `deploy.sh`, `keycloak-apply.sh`, `smoke.sh`; rollback `FRONTEND_MODE=pages`). |
| Admin console gate | ON with the owner's login on legion-server (`KC_ADMIN_VIA_TAILSCALE=true`). External forged-header test PASSED from outside the tailnet (404 without the header and with a forged one). Console opened from a tailnet device by the owner (OK) and the admin password was rotated. |
| Unmerged branches (local, not pushed) | `worktree-agent-a3b590b30d61118f1` (boosted navigation, city pages only). |
| Dependabot | #79 (compose) superseded by the Caddy 2.11 PR (cloudflared and mailpit bumps still open, cloudflared untested); #57 (Actions majors) replaced by #86 (merged, `5027644`; watch the first deploy after the monthly minutes reset); #80 (npm): the `qa-sw` failure was the service worker `Vary` bug, fixed in #83; Playwright 1.64.1 is NOT merged and Dependabot is told to skip `@playwright/test >= 1.61.0` (`.github/dependabot.yml`, guarded by a test): `tests/e2e/idp-passkey-last.spec.ts` (3 tests, Chromium virtual authenticator) fails every time on the CI host with 1.64.1 (0 of 3 runs, low load) and passes with 1.60.0 (3 of 3); CONFIRMED to be the version, not the load. Unknown: whether Playwright's CDP handling or the Chromium it ships is to blame, and which of 1.61 to 1.63 introduced it. Re-test a newer release (spec alone, fresh Keycloak, as `gh-runner` with the CI environment, see docs/SELF-HOSTED-RUNNER.md) before lifting the rule. |
| CI stability | Runner stop at 05:10 UTC on 2026-10-23: CONFIRMED, `unattended-upgrade` (zlib1g) then `needrestart` restarted both runner units and killed a running job; the kit now writes `50-travelmap-runner.conf` (#88; whether it prevents the restart shows at the next library upgrade the runners use). No OOM, no orphan processes or port clashes, memory and CPU fine (sysstat) in the failure windows. `idp-flow` failed 4 of 8 runs that day with different tests; the windows at 00:52 and 03:25 UTC are not determinable (the runner `_diag` logs were lost in the 05:10 restart). #88 makes the sign-up probe retry and the `email-verify/request` assertions report status and body, so the next failure explains itself; `restart-backend` already waits for `/api/health` = 200. |
| Open bugs | CLOCK-SKEW-01 (`test.fixme` in the sessions spec 12a); admin-console tailnet gate unverified against live Tailscale; migration 0014 not yet applied on the server. |

## 3. Order of work
1. **Lanes PR** (see the table above): push, CI, merge, then the owner registers the second runner.
   Keep the pending-commit rule: never push while important jobs run (concurrency cancels them).
2. **Re-run CI on main** (push of #77 triggers it) and check the deploys: they use GitHub-hosted runners, whose minutes are exhausted.
3. **Server** (owner, or Claude on the server): `update.sh` (applies migration 0014 and everything merged); after
   #77 set `KC_ADMIN_TAILSCALE_LOGIN`, deploy, then the **mandatory external spoof test** from a phone on mobile
   data with Tailscale off (`docs/SELF-HOSTING.md`, "Admin console"). Real sign-up test from mobile data; passkey
   test on the iPhone.
4. **Frontend on the server (same origin)**: merged (#81). Pending: the owner enables it with `FRONTEND_MODE=selfhost`
   (`docs/design/FRONTEND-SAME-ORIGIN.md`; rollback `FRONTEND_MODE=pages`), then verifies login and the session check.
5. **Session validation on every page** (the owner's pain: "checking session" on each navigation). Decide between
   the mountable-views refactor (option B in `docs/design/SESSION-ARCHITECTURE-DECISION.md`) and **E3: evaluate
   Qwik** (spike + go/no-go, see ROADMAP). Decide this **before** starting B to avoid doing the work twice. The
   boosted-navigation branch is only worth merging together with that refactor.
6. Dependabot: #65 (npm minor/patch) and #57 (github-actions majors) once CI is stable; monthly cadence, no rebases.
7. Smaller items: CLOCK-SKEW-01, `signalAllAcceptedCredentials` (not built), navbar city links without `title`,
   real-stack job on one origin, WebKit and real-device checks, owner deletes the 3 merged remote branches.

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
- Open PRs as **draft**, verify locally, mark ready once (every push to a PR costs a full CI run).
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
