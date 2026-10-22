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
| main | `d9dfc0a` (PRs #67 to #76 merged). Deploys of #76 to Pages/Workers were skipped while Actions billing was out. |
| CI cost | GitHub Actions minutes are exhausted and the owner will **not pay**. CI now runs on a **self-hosted runner on legion-server** (`docs/SELF-HOSTED-RUNNER.md`, repo variable `RUNNER`). Cost controls in `docs/CI-COST.md`. |
| PR #77 | Open (branch `claude/focused-lovelace-cryssy`): Keycloak admin console via Tailscale (ON by default, fail-closed), smoke retries, **plus** the CI cost work and the runner kit (stacked on purpose: it could not get a green CI without the runner). |
| CI on the runner | Green: typecheck x2, test-frontend, test-backend, test-scripts, build-backend, gitleaks, idp-flow (real Keycloak), e2e chromium. e2e-mobile also green. Pending: e2e-webkit (fix: `webkit-compat-libs.sh`) and Lighthouse (`--no-sandbox`), both fixed in the next push. |
| Frontend on the server | Merged with origin/main (c1a618a) on branch `merge-selfhost-frontend`, merge hash `<merge hash>`, not pushed; PR and CI (job `e2e-selfhost`, on `RUNNER`) pending. |
| Unmerged branches (local, not pushed) | `worktree-agent-a3b590b30d61118f1` (boosted navigation, city pages only). |
| Open bugs | CLOCK-SKEW-01 (`test.fixme` in the sessions spec 12a); admin-console tailnet gate unverified against live Tailscale; migration 0014 not yet applied on the server. |

## 3. Order of work
1. **Close PR #77**: let the e2e-webkit / e2e-mobile jobs finish, push the pending commits (Lighthouse
   `--no-sandbox`, roadmap E3, this file) in **one** push, wait for green on that commit, squash-merge.
2. **Re-run CI on main** so the skipped deploys (Pages, Workers) publish #76.
3. **Server** (owner, or Claude on the server): `update.sh` (applies migration 0014 and everything merged); after
   #77 set `KC_ADMIN_TAILSCALE_LOGIN`, deploy, then the **mandatory external spoof test** from a phone on mobile
   data with Tailscale off (`docs/SELF-HOSTING.md`, "Admin console"). Real sign-up test from mobile data; passkey
   test on the iPhone.
4. **Frontend on the server (same origin)**: merge origin/main into the hosting branch, resolve `.planning`,
   `ci.yml` and kit conflicts, tests, PR, CI, merge. Owner enables it with `FRONTEND_MODE=selfhost`
   (`docs/design/FRONTEND-SAME-ORIGIN.md`; rollback `FRONTEND_MODE=pages`).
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
  host needs java and pg_dump 16 (`ci-tools.sh`, PostgreSQL apt repo, key fingerprint verified, low pin); WebKit needs ICU 74 and libxml2.so.2 from 24.04 (`webkit-compat-libs.sh`, private dir + `LD_LIBRARY_PATH`).
- Do not `systemctl restart` the runner while a job runs (it cancels the job).
- GitHub's per-minute charge for self-hosted runners was announced and postponed (see `docs/CI-COST.md`); re-check it.

**Reading CI cheaply**
- `pull_request_read get_check_runs` (PR 77) is compact. `list_workflow_runs` is huge: always pass a small
  `per_page`. `get_job_logs` with `return_content` is dominated by Postgres container logs for backend jobs: call
  it **without** `return_content`, take `logs_url`, `curl` it into the scratchpad and `grep` (works from this sandbox).

**Sandbox quirks**
- No Docker daemon; real Caddy 2.10 binary for shell tests; Postgres via `service postgresql start`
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
phases/TRACEABILITY with `<merge hash>` placeholders to fill at merge).
