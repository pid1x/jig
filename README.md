# software-factory

An open-source software factory: agent tasks that turn tickets and PRs into
reviewed, merged code.

> **Status: just started.** One task: review posts a verdict on a PR labelled
> `agent:review` (`.github/workflows/review.yml`).

## Start slow

Every trigger is an accelerator. The brakes are automated checks, automated
review and human review. Add one trigger at a time, keep a human on every
merge, and cap every loop of runs.

The words used here are defined in [GLOSSARY.md](./GLOSSARY.md).

## Developing

```bash
npm install
npm run check
```

See [AGENTS.md](./AGENTS.md) for the conventions agents and humans follow
here.

## License

MIT
