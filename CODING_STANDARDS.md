# Coding standards

## Name things with the glossary

A variable, file or doc that talks about the factory uses the terms in
[GLOSSARY.md](./GLOSSARY.md). A `job` in one file and a `task` in another
send the next reader looking for two concepts where there is one.

## Nothing consumer-specific in the package

A path, command, label or ticket tracker that differs between consumers is a
config value, not a literal. If you are about to write a consumer's name in
the package, add a config field instead.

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
