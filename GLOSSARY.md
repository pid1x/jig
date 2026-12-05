# Glossary

The words this repo uses for a software factory. When you reach for a word
under _Avoid_, use the term above it.

**Jig**: this product: the CLI that runs tasks, the API for defining them,
and the tasks it ships as presets. A user builds their software factory with
Jig; Jig is not the factory itself.

## Tasks and runs

**Task**: a kind of work the factory performs, defined once and run many
times: review, explore, implement, ratchet. A task may work on a ticket, a
PR, or the codebase as a whole.
_Avoid_: job, workflow, action, as names for the task. A CI vendor's workflow
file is where a task is wired up, not the task.

**Trigger**: the event that starts a run: a change in the ticket tracker or
git host, a clock in the orchestrator, or another run.

**Run**: one execution of a task on one runner, from its trigger to its
finish. A run never waits for a human: it ends, and the human's later change
to the ticket tracker or git host triggers a new run.
_Avoid_: session

**Runner**: the disposable machine a run executes on. Nothing on it survives
the run.
_Avoid_: server, host, box, compute, sandbox

## Services

**Ticket tracker**: where tickets live, and the factory's human interface.
_Avoid_: issue tracker, ticket manager, project board

**Ticket source**: anything outside the factory that creates tickets: a
feedback button, a monitor, an error tracker.
_Avoid_: data source, trigger source, intake

**Git host**: where branches, PRs and reviews live.
_Avoid_: code host, forge, repo

**Orchestrator**: receives triggers, starts runs on runners, and records
which runs are queued, in flight or finished.
_Avoid_: dispatcher, scheduler, control plane

**Observability platform**: where runners send logs, traces and status.
Optional.
_Avoid_: observability, logs, monitoring, dashboard

## This package

**Consumer**: a repository that uses the factory's tasks, through its
config file and a few lines of workflow.
_Avoid_: client, user repo, host project
