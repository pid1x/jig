# Jig

Build your own software factory: agent tasks that turn tickets and PRs into
reviewed, merged code.

A jig (/dʒɪɡ/) is the workshop fixture that guides a tool, so every part comes
out the same no matter who holds it. Jig does that for agents.

> **Status: just started.** No tasks yet.

## Start slow

Every trigger makes the factory faster, and only automated checks, automated
review and human review make its output trustworthy. Add one trigger at a
time, keep a human on every merge, and cap every loop of runs.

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
