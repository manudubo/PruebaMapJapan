# Archived work

## boosted-navigation.patch

Four commits (`git format-patch`, 2026-10-22) that swap city pages in place instead of reloading the document, so
moving between city pages does not repeat the Keycloak session check:

- release the map, widgets and gestures a city page owns;
- swap city pages in place (`frontend/src/modules/boost.ts`, 381 lines, with `boost.test.ts` and `boost-lifecycle.test.ts`);
- prove it in a browser (`tests/e2e/boosted-navigation.spec.ts`);
- record it in the session decision and planning.

It was never merged: it only helps city to city navigation (not search to city nor the authenticated area) and is worth
taking only together with the mountable-views refactor, see `../SESSION-ARCHITECTURE-DECISION.md` and
`../QWIK-EVALUATION.md`. It was written against `d9dfc0a` (#76); `main` has moved since (for example `Navbar.ts`), so
apply it on a branch with `git am --3way docs/design/archive/boosted-navigation.patch` and expect conflicts there.
It exists here only so the work is not lost with the sandbox it was written in.
