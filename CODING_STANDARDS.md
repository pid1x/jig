# Coding standards

## Name things with the glossary

A variable, file or doc that talks about the factory uses the terms in
[GLOSSARY.md](./GLOSSARY.md). A `job` in one file and a `task` in another
send the next reader looking for two concepts where there is one.

## Nothing consumer-specific in the package

A path, command, label or ticket tracker that differs between consumers is a
config value, not a literal. If you are about to write a consumer's name in
the package, add a config field instead.

## Imports point inward

The package has four modules under `src/`: `core`, `adapters/*`, `presets/*`
and `cli`. Imports point inward only:

```
cli → presets → core ← adapters
```

| Module     | May import from                      |
| ---------- | ------------------------------------ |
| `core`     | `core`                               |
| `adapters` | `adapters`, `core`                   |
| `presets`  | `presets`, `core`                    |
| `cli`      | `cli`, `presets`, `adapters`, `core` |

`core` owns the ports; an adapter implements one, and `cli` wires adapters
into presets. A preset that needs the git host asks `core` for the port, not
`adapters/github` for the implementation. `npm run lint:imports` (part of
`npm run check`) fails on any relative import against this direction and
names the offending import.

## Parse untrusted input with a schema, at the edge

Config files, environment variables, agent output and API responses get a zod
schema before the values are used. Parse once, at the boundary.

## Fail loudly

A run that cannot continue throws with a message saying what was missing and
how to fix it. A run that ends green while doing nothing is the worst outcome:
nobody looks.

## Inject the clock

A function that calls `Date.now()` cannot be tested at a fixed moment. Take
the time as an argument.

## Test through the public interface

Tests call what a task or module exports, not its internals, so a refactor
leaves them alone.

## Every module has tests

A module is a folder in `src/` with an `index.ts`. Its tests live in its
`tests/` folder and import only that `index.ts`. `npm run lint:modules` fails
on a module without them: an untested module is one nobody can refactor
safely.

## Keep functions small and flat

oxlint caps a function at 50 lines, 3 parameters and 3 levels of nesting. An
agent never tires of a long function, so the limit has to come from a rule.

- Too long: pull each step into a named function. The names become the
  outline a reader skims.
- Too many parameters: pass one object with named fields.
- Too deep: return early instead of nesting, and move the loop body into its
  own function.

Name things in words. `e`, `err`, `ctx`, `res`, `req`, `msg`, `val` and `btn`
are banned: write `error`, `context`, `response`.

## Every changed line is mutation-tested

`npm run mutate` changes each line you changed in `src/` in small ways (`>`
becomes `>=`, `true` becomes `false`) and runs the tests. A change no test
notices is a surviving mutant, and one survivor fails the check. Coverage
says a line ran; a killed mutant says a test would notice it break.

Kill a survivor with a test through the module's `index.ts`. Only a mutant
that truly cannot matter, such as a log line's wording, gets
`// Stryker disable next-line all: <reason>`, so the reviewer can judge the
reason.
