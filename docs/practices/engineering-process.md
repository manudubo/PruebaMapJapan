# Engineering process

## Why
Small, reviewable changes keep history readable and make revert cheap.

## Rule
Follow Google Engineering Practices (https://github.com/google/eng-practices) for all code written or reviewed here:
- CLs must be small and focused: one logical change per commit.
- Commit description: short imperative first line, then the WHY in the body.
- Approve when the change improves code health, not only when it is perfect.
- Review comments are prefixed: must-fix, suggestion, or nit.
- Self-review your own diff before declaring done.
- Run `npm run typecheck && npm run test:run` before committing.

## Enforcement
Review, plus CI (`.github/workflows/ci.yml`).
