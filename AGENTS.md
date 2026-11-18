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
Keycloak theme/flow versioning (clone as `-vN`, never edit in place), engineering process, UI standards, mobile lens (seven questions per UI change).
Index and details: `docs/practices/README.md`.
