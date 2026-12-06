// The port contract suite: every case runs against the in-memory fake and
// against the GitHub adapter replaying recorded HTTP responses. Both must
// give the same outcome, so the fake cannot drift from GitHub unnoticed.

import { describe, expect, it } from "vitest";
import { createFakeGitHub } from "../../../../core/fakes/fake-github.js";
import { createGitHubAdapter } from "../../index.js";
import { contractCases, type ContractCase, type Ports } from "./cases/index.js";
import { loadRecording, replayFetch } from "./replay.js";

type Connection = { ports: Ports; problems: () => string[] };

const implementations: {
  name: string;
  connect: (c: ContractCase) => Connection;
}[] = [
  {
    name: "fake GitHub",
    connect: (c) => ({ ports: createFakeGitHub(c.seed), problems: () => [] }),
  },
  {
    name: "GitHub adapter with recorded responses",
    connect: (c) => {
      const replay = replayFetch(loadRecording(c.recording));
      const ports = createGitHubAdapter({
        token: "test-token",
        owner: "acme",
        repo: "widgets",
        fetch: replay.fetch,
      });
      return { ports, problems: replay.problems };
    },
  },
];

describe.each(implementations)("$name", ({ connect }) => {
  describe.each(Object.entries(contractCases))("%s", (_port, cases) => {
    it.each(cases)("$operation: $name", async (c) => {
      const { ports, problems } = connect(c);

      const outcome = await c.act(ports).then(
        (value) => ({ resolves: value }),
        () => ({ rejects: true as const })
      );

      expect(problems()).toEqual([]);
      expect(outcome).toEqual(c.outcome);
    });
  });
});
