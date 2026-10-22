# CI cost: how the pipeline spends GitHub Actions minutes

The repository is private, so Actions draws on the plan's monthly allowance. In the week of 2026-10-15
to 2026-10-22 it ran 80 times at about 47 minutes each (CI 32, Keycloak flow 10, scans 5), roughly
3,800 minutes, and the allowance ran out: jobs stopped starting with "recent account payments have
failed or your spending limit needs to be increased".

## What runs when

| Event | Always | Only when the change needs it |
|---|---|---|
| Pull request (ready for review) | unit jobs: typecheck, backend and frontend tests, script tests, backend build, gitleaks (about 11 min) | **ui** (browser suites: e2e chromium, webkit, mobile, accessibility, about 26 min) when `frontend/`, `tests/`, `contracts/`, root package files or `.github/workflows/` changed; **stack** (real Keycloak + backend + Postgres, about 10 min) when ui or `backend/`, `keycloak/`, `terraform/`, `scripts/ci/` changed |
| Pull request in draft | nothing | nothing |
| Push to main | the unit jobs (the deploy workflows follow `CI`) | nothing heavy: the pull request already ran them on the merged result |
| Weekly (Monday 04:37 UTC) and manual dispatch | everything | everything |

`scripts/ci/changed-paths.sh` makes the decision and `scripts/ci/changed-paths.test.sh` tests it. A
docs, `.planning` or `deploy/selfhost`-only change costs the unit jobs (about 11 minutes) instead
of 47. A newer commit on a pull request cancels the run in progress; a push to main is never
cancelled.

Dependabot is monthly and never re-bases by itself: each update PR, and each automatic re-base of an
open one after a merge, used to cost a full run. Security updates are not tied to that schedule.

## How to work with it

1. Open the pull request as a **draft**, verify locally (`cd frontend && npm run typecheck &&
   npm run test:run`, the backend suite with Postgres, the mocked e2e you touched, `bash
   deploy/selfhost/tests/scripts.test.sh`, shellcheck) and push to it freely: nothing runs.
2. Mark it **ready for review** when it is done. CI runs once.
3. Merge when green. Do not push tiny fixes one by one: each push to a ready pull request re-runs
   the jobs it needs.
4. To run everything on demand: Actions, the workflow, "Run workflow".

## Knobs if it is still too much

- Move `e2e-webkit` and `e2e-mobile` to the weekly run only (about 13 minutes per pull request).
- Run `idp-flow` only when `keycloak/`, `terraform/` or the auth code changed.
- Run CI on the server's own self-hosted runner: see the next section and
  [SELF-HOSTED-RUNNER.md](SELF-HOSTED-RUNNER.md).

## Does GitHub charge for self-hosted runner minutes? (checked 2026-10-22)

**No, not today.** In December 2025 GitHub announced a platform charge of $0.002 per minute for
self-hosted runner usage in private repositories, to start in March 2026. It was postponed within a day
("We're postponing the announced billing change for self-hosted GitHub Actions to take time to
re-evaluate our approach"; sources differ on 15 or 17 December 2025). Pages dated August to October
2026 report that it has never been billed and that no new date is announced: postponed, not
cancelled, so it could return in a revised form. Separately, GitHub-hosted minutes got up to 39%
cheaper on 2026-01-01 (Linux 2-core $0.006/min). Self-hosted usage does not draw on the plan's
allowance in the meantime.

Caveat: this came from a web search over secondary sources (vendor blogs), not from GitHub's
changelog, which could not be fetched. Before relying on it, read the current text at
<https://docs.github.com/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions>
and the GitHub changelog entry "Pricing changes for GitHub Actions". Sources:
<https://tenki.cloud/blog/github-actions-runner-pricing-2026>,
<https://www.crosstecch.com/blog/self-hosted-github-actions-runners-real-cost>,
<https://prodevs.in/tutorials/self-hosted-github-runners-cost-2026/>.
