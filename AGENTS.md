# Instructions for any AI agent or contributor

This file is the tool-neutral entry point (Claude, Codex, Gemini, Copilot, Cursor, humans).
`CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` defer to it.

## Mandatory
1. Read `docs/practices/README.md` and follow every practice that covers the area you touch. These
   rules are binding, not suggestions. If one blocks the task, stop and ask the owner; do not bypass it.
2. Project guide (commands, architecture, data shape, TypeScript rules, deployment): `CLAUDE.md`.
3. Run `npm run typecheck && npm run test:run` before committing.
4. When the owner agrees a new standing rule, add it to `docs/practices/` (file plus index row) in the same commit.

## Practices today
Keycloak theme/flow versioning (clone as `-vN`, never edit in place), engineering process, fluidity (handle View Transition promises, never wait in silence), UI standards, controls, dialogs and sheets (one rhythm, `dialogs.md`), UI layout review (twelve rules, guarded by `ui-layout-lint`; screenshots at 390/768/1280/1920 before a UI change is done), mobile lens (seven questions per UI change), desktop lens (five questions at 1280/1920), styleguide page and visual baselines (picture baselines come only from the CI workflow).
Index and details: `docs/practices/README.md`. Naming (what still says Japan and why, repo rename runbook): `docs/design/ux-redesign-v4/05-generic-naming-and-repo-rename.md`. UI review skill (one copy, tracked): `.claude/skills/ui-review/SKILL.md`.
