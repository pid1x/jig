## Verification checks

Run `npm run check` before you report a change as complete. It runs, in
order:

1. `npm run format:check`: Prettier
2. `npm run lint`: oxlint (`.oxlintrc.json`)
3. `npm run typecheck`: `tsc` with no emit
4. `npm run test`: Vitest

The pre-commit hook refuses any file over 5000 tokens, including one you only
touched, so editing a large file means splitting it in the same change.

## Words

This repo builds a software factory. Use the terms in
[GLOSSARY.md](./GLOSSARY.md), and only those, in code, docs, issues and PRs.
The `software-factory` skill explains them in depth.

## This repo is public

Everything you commit here is published. Never commit code, prompts, logs,
diffs or ticket text from a project that uses the factory. Examples use
made-up projects.

## Changes to the factory get human review

A PR that changes a task (its workflow, prompt or scripts) is merged by a
human, never by a run. A factory that edits its own brakes can remove them.

## Agent skills

### Issue tracker

Issues and PRDs live as GitHub issues on `pid1x/software-factory`, managed
with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### PRs and diagrams

- **PR body**: skill `pr`. Where the change has a flow, access rights or a
  state change, the Summary carries a picture from skill `diagram`, not
  Mermaid. A run has no browser and no tldraw account, so it uses the `pr`
  skill's text views (call tree, file tree, diff) instead.
- **Diagrams**: skill `diagram`. Boards live in the tldraw workspace
  "Software Factory". A PR's picture is drawn on the one board
  `PR diagrams`, emptied first, instead of a new board; a ticket's diagram
  gets its own board `#<n> <topic>`.
- **Where pictures go**: on the orphan branch `pr-pictures`, in a folder
  named after the PR's branch, never on `main` or in `docs/`. The PR or ticket
  links each picture by commit, so a later push cannot change it:
  `https://github.com/pid1x/software-factory/blob/<commit>/<folder>/<file>?raw=true`.
