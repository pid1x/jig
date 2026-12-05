# software-factory

An open-source software factory: agent tasks that turn tickets and PRs into
reviewed, merged code.

> **Status: just started.** No tasks yet.

## Start slow

Each trigger lets agents open PRs faster than you can read them. Every PR
passes three gates: automated checks, automated review, and a human who
merges. Add one trigger at a time, throttled, and open the throttle as the
gates earn trust. Cap every loop of runs at a few tries.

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
