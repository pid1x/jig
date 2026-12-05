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

## Decisions

A decision that is hard to reverse, surprising without context and the result
of a real trade-off becomes an ADR in [docs/adr/](./docs/adr/), in the same PR
that implements it. See its README.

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
