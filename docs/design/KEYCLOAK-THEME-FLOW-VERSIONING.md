# Keycloak themes and flows: clone-and-version policy

Owner rule. Applies to every Keycloak **theme** (`keycloak/themes/*`) and every authentication
**flow** (`terraform/keycloak/flows.tf`) of the `japan-trip` realm.

## Why

A theme or flow is selected by a single pointer (`login_theme` / `email_theme` / `account_theme` in the
realm, `browser_flow` / `registration_flow` / `direct_grant_flow` in `keycloak_authentication_bindings`).
If we edit the object that pointer already targets, undoing a bad change means reverting code and
re-deploying under pressure. If we edit a **clone** and move the pointer, undoing it is changing the
pointer back. Rollback becomes one line and does not depend on git archaeology.

## Rule

1. **Non-trivial change to an existing theme/flow: never edit it in place. Clone it, edit the clone,
   then repoint.** The original stays untouched and keeps working until the clone is proven.
2. **Trivial change: edit in place.** Typo in a message bundle, a colour token, a copy tweak, a CSS
   fix with no markup change. Rule of thumb: if you would need more than one commit, touch a `.ftl`
   structure, or add/remove/reorder an execution in a flow, it is **non-trivial** (clone). When in
   doubt, clone.
3. **Keycloak-upgrade-driven changes** (new base templates after a Keycloak bump, see
   `KEYCLOAK-UPGRADE.md`) count as non-trivial.

## Naming and versioning

Integer versions, suffix `-vN`. The unversioned name is **v1**; the first clone is **v2**.

| Object | v1 (current) | Next version |
|---|---|---|
| Theme directory | `japan-trip` | `japan-trip-v2`, `japan-trip-v3`, ... |
| Browser flow alias | `browser-passkey` | `browser-passkey-v2`, ... |
| Registration flow alias | `registration-passkey` | `registration-passkey-v2`, ... |

- Sub-flows, executions and configs of a cloned flow take the same `-vN` suffix so aliases never
  collide inside the realm (Keycloak requires unique aliases per realm).
- A theme version covers the whole theme directory (login + account + email). Do not version the
  three parts separately.
- Never reuse or rename a version number. v2 is v2 forever; the next change is v3.
- No semantic minor/patch numbers: anything small enough for a patch is edited in place (rule 2).

## Procedure

1. Copy the current active object to `-v(N+1)` (`cp -r keycloak/themes/japan-trip keycloak/themes/japan-trip-v2`,
   or duplicate the Terraform flow resources with the new suffix).
2. Make the change only in the clone. The old object must not change in the same PR.
3. Keep the pointer in **one place** (a Terraform `local` / variable such as `active_login_theme`,
   `active_browser_flow`) so switching is a single-line diff. The pointer change is its own commit.
4. Run the checks and E2E against the clone before moving the pointer in production (UI rules still
   apply to the clone: square corners, no emojis; `frontend/tests/ui-square-corners.test.ts`,
   `ui-no-emoji.test.ts`; the Keycloak flow CI job `.github/workflows/keycloak-flow.yml`).
5. Move the pointer (`terraform apply`). The previous version stays deployed and selectable.

## Rollback

Change the pointer back to the previous version and apply. Nothing else. Do not delete or edit the
clone while investigating; it is evidence.

## Deprecation and deletion

- A version can be **deprecated and deleted** once the live pointer is two or more versions ahead of it.
  Example: when v3 is live and stable, v1 may be removed; v2 stays as the rollback target for v3.
- Always keep **the active version and its immediate predecessor**. Never delete the predecessor of
  the live version.
- "Stable" means: live in production with no rollback needed for the soak period agreed in the PR
  (default: one trip-planning cycle with no auth incident) and the E2E suite green.
- Deleting = removing the theme directory or the Terraform flow resources in a dedicated commit
  ("Remove deprecated japan-trip v1") so the history shows exactly what went and when.
- Before deleting a flow, confirm no binding (`browser_flow`, `registration_flow`, `direct_grant_flow`,
  `reset_credentials_flow`, `first_broker_login_flow`, client-level overrides) still points at it.

## Checklist for reviewers

- [ ] Change is non-trivial, so a `-vN` clone exists and the original is unchanged.
- [ ] Pointer lives in one variable and its switch is a separate commit.
- [ ] Aliases carry the `-vN` suffix throughout the cloned flow.
- [ ] Previous version still present (rollback target).
- [ ] Any version two behind the live one is removed in its own commit, not mixed with feature work.

## Current state

Single version of each object, implicitly **v1**: theme `japan-trip`, flows `browser-passkey` and
`registration-passkey`. No migration needed: the next non-trivial change creates the first v2.
