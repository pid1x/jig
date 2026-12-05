import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createFakeAgent } from "./fakes/fake-agent.js";
import { createFakeGitHub } from "./fakes/fake-github.js";
import { runTask } from "./run.js";
import { defineTask, type Action } from "./task.js";

// Made-up tasks on a ticket that turn the agent's commits into a draft PR.
// Driven through the core run entry; asserts on what lands on the fake GitHub.
const output = z.object({ body: z.string(), commits: z.array(z.string()) });
type Output = z.infer<typeof output>;

const buildTask = (
  actions: (out: Output) => Action[],
  blockedBy?: () => number[]
) =>
  defineTask({
    name: "build",
    trigger: { kind: "label-added", subject: "ticket", label: "build" },
    prompt: (context) => `Build #${context.ticket.number}.`,
    output,
    actions,
    blockedBy,
  });

const toCommits = (shas: string[]) =>
  shas.map((sha) => ({ sha, message: `Add ${sha}` }));

const draft = ({ body, commits }: Output): Action => ({
  kind: "open-draft-pull-request",
  title: "Count widgets",
  body,
  commits: toCommits(commits),
  labels: ["agent:review"],
});

const openDraft = buildTask((out) => [
  draft(out),
  { kind: "comment", body: "Opened a draft PR." },
]);

const BRANCH = "agent/build-3-1";
const BOT = { login: "factory[bot]", id: 9 };

type Options = {
  body?: string;
  commits?: string[];
  branches?: Record<string, string[]>;
  sender?: { login: string; id: number };
};

const run = async (
  task: ReturnType<typeof buildTask>,
  { body = "Closes #3", commits = ["c1"], branches, sender }: Options = {}
) => {
  const github = createFakeGitHub({
    tickets: [
      {
        number: 3,
        title: "Count widgets",
        body: "Count them.",
        author: "alice",
        authorAssociation: "OWNER",
        labels: ["build", "triage"],
      },
      {
        number: 2,
        title: "Crates",
        body: "",
        author: "alice",
        authorAssociation: "OWNER",
      },
    ],
    branches,
  });
  const outcome = await runTask(task, {
    event: {
      kind: "label-added",
      subject: { kind: "ticket", number: 3 },
      label: "build",
      sender: sender ?? { login: "alice", id: 1 },
    },
    ports: {
      gitHost: github.gitHost,
      ticketTracker: github.ticketTracker,
      agent: createFakeAgent({
        rawOutput: JSON.stringify({ body, commits }),
        commits,
      }),
      checks: { run: async () => ({ passed: true, output: "" }) },
      logger: { log: () => {} },
    },
    settings: {
      workdir: "/tmp/checkout",
      model: "a-model",
      credentials: { name: "MODEL_TOKEN", value: "secret" },
      labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
      runUrl: undefined,
      runId: "1",
      commitAuthor: { name: "factory[bot]", email: "9+factory[bot]@x.test" },
      botLogin: BOT.login,
    },
  });
  return { github, outcome };
};

const credit = "<!-- software-factory triggered-by: alice 1 -->";
const trailer = "Co-authored-by: alice <1+alice@users.noreply.github.com>";

describe("a run that opens a draft PR", () => {
  it("opens it from a fresh branch, labelled, closing the ticket and crediting the human", async () => {
    const { github, outcome } = await run(openDraft);

    expect(outcome).toEqual({ status: "finished" });
    expect(github.openedPullRequests()).toEqual([
      {
        number: 4,
        title: "Count widgets",
        body: `Closes #3\n\n${credit}`,
        author: "factory[bot]",
        authorAssociation: "NONE",
        headRef: BRANCH,
        headSha: "c1",
        baseRef: "main",
        isFork: false,
        closesTickets: [3],
        labels: ["agent:review"],
        diff: "",
        draft: true,
      },
    ]);
    expect(github.branches()).toEqual([BRANCH]);
    expect(github.commitsOn(BRANCH)).toEqual([
      {
        sha: "c1",
        message: `Add c1\n\n${trailer}`,
        author: { name: "factory[bot]", email: "9+factory[bot]@x.test" },
      },
    ]);
    expect(github.labelsOf(3)).toEqual(["triage"]);
    expect(github.commentsOn(3)).toEqual(["Opened a draft PR."]);
    expect(github.labelsOf(2)).toEqual([]);
  });

  it("links every ticket the body closes with one of GitHub's keywords", async () => {
    const { github } = await run(openDraft, {
      body: "close #1, Fix #2, resolve #3, fixes #4, resolves #5, closes  #6",
    });

    expect(github.openedPullRequests()[0]?.closesTickets).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("credits nobody when the factory's bot triggered the run", async () => {
    const { github } = await run(openDraft, { sender: BOT });

    expect(github.openedPullRequests()[0]?.body).toBe("Closes #3");
    expect(github.commitsOn(BRANCH)[0]?.message).toBe("Add c1");
  });

  it("never pushes onto a branch an earlier attempt left behind", async () => {
    const { github, outcome } = await run(openDraft, {
      branches: { [BRANCH]: ["old1"] },
    });

    expect(outcome).toEqual({
      status: "blocked",
      step: "apply",
      reason: `Push to ${BRANCH} rejected: its tip is old1, not undefined`,
    });
    expect(github.commitsOn(BRANCH).map((commit) => commit.sha)).toEqual([
      "old1",
    ]);
  });

  it.each([
    {
      when: "the agent made no commits",
      task: openDraft,
      commits: [],
      step: "validation",
      reason:
        "The agent made no commits, so there is nothing to open a PR from.",
    },
    {
      when: "the task asks for two pushes",
      task: buildTask(({ body, commits: [first = "", second = ""] }) => [
        draft({ body, commits: [first] }),
        { kind: "push-commits", commits: toCommits([second]) },
      ]),
      commits: ["c1", "c2"],
      step: "validation",
      reason: "The task asked for 2 pushes; a run pushes at most once.",
    },
    {
      when: "the task pushes to a PR while working on a ticket",
      task: buildTask(({ commits }) => [
        { kind: "push-commits", commits: toCommits(commits) },
      ]),
      commits: ["c1"],
      step: "apply",
      reason: "A push-commits action needs a PR to push to",
    },
    {
      when: "the task posts review comments on a ticket",
      task: buildTask(() => [
        {
          kind: "review-comments",
          comments: [{ path: "src/widget.ts", line: 1, body: "Rename" }],
        },
      ]),
      commits: [],
      step: "apply",
      reason: "No PR #3",
    },
  ])(
    "blocks without opening a PR when $when",
    async ({ task, commits, step, reason }) => {
      const { github, outcome } = await run(task, { commits });

      expect(outcome).toEqual({ status: "blocked", step, reason });
      expect(github.openedPullRequests()).toEqual([]);
      expect(github.commitsOn(BRANCH)).toEqual([]);
    }
  );

  it("blocks at preflight when a ticket it depends on does not exist", async () => {
    const { outcome } = await run(
      buildTask(
        (out) => [draft(out)],
        () => [99]
      ),
      {}
    );

    expect(outcome).toEqual({
      status: "blocked",
      step: "preflight",
      reason: "No ticket #99",
    });
  });
});
