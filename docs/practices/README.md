# Repo best practices

Binding rules for this repo, one file per topic. They are **mandatory reading** before a change in the
area they cover, for every contributor, human or AI (Claude, Codex, Gemini, Copilot, Cursor, any other).
`AGENTS.md` is the tool-neutral entry point and points here; `CLAUDE.md`, `GEMINI.md` and
`.github/copilot-instructions.md` defer to it. Reviewers check changes against this folder, and
`frontend/tests/practices-index.test.ts` keeps the index and the entry points consistent.

## Index

| Topic | Rule in one line | File |
|---|---|---|
| Keycloak themes and flows | Non-trivial change: clone as `-vN`, edit the clone, repoint; rollback = repoint back | [keycloak-theme-flow-versioning.md](keycloak-theme-flow-versioning.md) |
| Engineering process | Small focused CLs, WHY in the description, self-review, must-fix / suggestion / nit | [engineering-process.md](engineering-process.md) |
| UI | Square corners, no emojis, state never by glyph or colour alone; guarded by tests | [ui-standards.md](ui-standards.md) |

## Adding a practice

1. One topic per file, `kebab-case.md`, in this folder.
2. Structure: **Why**, **Rule**, **Procedure** (if any), **Review checklist**. Short and imperative.
3. Add a row to the index above in the same commit.
4. Prefer a test or CI check that enforces it; say which one in the file. A rule nothing checks will drift.
5. Changing or dropping a practice needs the owner's explicit decision; state it in the commit body.

Design decisions and research (the "why we chose X" history) stay in `docs/design/`. This folder holds
only standing rules.
