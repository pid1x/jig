# software-factory

An open-source software factory: agent tasks that turn tickets and PRs into
reviewed, merged code.

> **Status: just started.** Two tasks: implement opens a draft PR for a
> ticket labelled `agent:implement` (`.github/workflows/implement.yml`) and
> labels it `agent:review`; review fixes what it can and posts a verdict on a
> PR labelled `agent:review` (`.github/workflows/review.yml`).

## Start slow

Each trigger lets agents open PRs faster than you can read them. Every PR
passes three gates: automated checks, automated review, and a human who
merges. Add one trigger at a time, throttled, and open the throttle as the
gates earn trust. Cap every loop of runs at a few tries.

The words used here are defined in [GLOSSARY.md](./GLOSSARY.md).

## Config

A consumer configures the factory in `software-factory.json`. The CLI reads
it from the directory it runs in, or from the path given with
`--config <file>`. The file must exist; every option is optional, so `{}`
uses every default. This repository's own config is
[software-factory.json](./software-factory.json).

```json
{
  "labels": {
    "implement": "agent:implement",
    "review": "agent:review",
    "inProgress": "agent:in-progress",
    "blocked": "agent:blocked"
  },
  "checkCommand": "npm run check",
  "model": { "name": "opus", "access": "oauth-token" }
}
```

| Option              | Default             | Meaning                                                                                     |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| `labels.implement`  | `agent:implement`   | Trigger label for implement on a ticket.                                                    |
| `labels.review`     | `agent:review`      | Trigger label for review on a PR; implement adds it to the PR it opens.                     |
| `labels.inProgress` | `agent:in-progress` | Set while a run works.                                                                      |
| `labels.blocked`    | `agent:blocked`     | Set when a run fails.                                                                       |
| `checkCommand`      | none                | Shell command run in the checkout before a run pushes commits. Without it, such runs block. |
| `model.name`        | `opus`              | The model the agent uses.                                                                   |
| `model.access`      | `oauth-token`       | `oauth-token` reads `CLAUDE_CODE_OAUTH_TOKEN`, `api-key` reads `ANTHROPIC_API_KEY`.         |
| `protectedPaths`    | see below           | Globs of paths no run may change; a run whose commits touch one ends blocked.               |

Secrets never go in the config: the model token and the GitHub App token stay
in the workflow's environment. So does `FACTORY_BOT_LOGIN`, the App's bot
login: runs trust the PRs that bot opens, and when it adds `agent:review` to
one, review credits the human who started implement (recorded in the PR
body) as co-author, never the bot. An unknown option or a bad value fails the run
with a message naming the field. The workflow's job-level `if` names the
trigger label too, so rename a label in both places.

Read the config from a checkout of the default branch, not from the PR under
review, so a PR cannot change the check command. The command still runs in the
PR's checkout, so the scripts it calls come from the PR: the gate below stops
the agent from changing them, and a human reviews any PR that does.

### Protected paths

The check command runs in the checkout the agent edited, so the files it
reads are gates: a run whose commits change one ends blocked with nothing
pushed. So does a run whose agent leaves changes it did not commit, since the
checks would then not judge the commits that get pushed. `protectedPaths`
lists the gates as globs from the repository root (`*` within one path
segment, `**` across segments). The default,
`DEFAULT_PROTECTED_PATHS` in [src/core/gates.ts](./src/core/gates.ts),
covers the pre-commit hook (`.husky/**`, `.githooks/**`), `scripts/**`,
`package.json` and `package-lock.json` (which define `npm run check`),
`software-factory.json` itself, the lint, format, test, mutation
(`stryker.config.*`) and TypeScript configs, and the standards a review reads
(`AGENTS.md`, `CLAUDE.md`, `CODING_STANDARDS.md`). A list in the config
replaces the default, so keep your hook, your check scripts, the manifest that
names the check command, your standards and `software-factory.json` in it.

## Developing

```bash
npm install
npm run check
```

See [AGENTS.md](./AGENTS.md) for the conventions agents and humans follow
here.

## License

MIT
