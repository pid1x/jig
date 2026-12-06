// Keeps the contract suite complete and the recordings publishable: every
// port operation has a case, every recording belongs to a case, and no
// recording holds a token or a header.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFakeGitHub } from "../../../../core/fakes/fake-github.js";
import { createGitHubAdapter } from "../../index.js";
import { contractCases } from "./cases/index.js";
import { loadRecording, RECORDINGS_DIR } from "./replay.js";

const allCases = Object.values(contractCases).flat();

const recordingFiles = readdirSync(RECORDINGS_DIR).filter((f) =>
  f.endsWith(".json")
);

const TOKEN_PATTERNS = [
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_/,
  /x-access-token/i,
  /"authorization"/i,
  /bearer /i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

describe("contract suite coverage", () => {
  const implementations = {
    "fake GitHub": createFakeGitHub(),
    "GitHub adapter": createGitHubAdapter({
      token: "test-token",
      owner: "acme",
      repo: "widgets",
    }),
  };

  describe.each(Object.entries(implementations))("%s", (_name, ports) => {
    it.each(Object.keys(contractCases) as (keyof typeof contractCases)[])(
      "has a contract case for every %s operation",
      (port) => {
        const tested = new Set(contractCases[port].map((c) => c.operation));
        const untested = Object.keys(ports[port]).filter(
          (op) => !tested.has(op)
        );

        expect(untested).toEqual([]);
      }
    );
  });

  it("uses every recording, and every case has one", () => {
    const used = new Set(allCases.map((c) => `${c.recording}.json`));

    expect(recordingFiles.filter((f) => !used.has(f))).toEqual([]);
    expect([...used].filter((f) => !recordingFiles.includes(f))).toEqual([]);
  });
});

describe.each(recordingFiles)("recording %s", (file) => {
  const text = readFileSync(new URL(file, RECORDINGS_DIR), "utf8");

  it("parses as a recording", () => {
    expect(() => loadRecording(file.replace(/\.json$/, ""))).not.toThrow();
  });

  it("holds no token or credential", () => {
    expect(TOKEN_PATTERNS.filter((p) => p.test(text))).toEqual([]);
  });

  it("talks only about the made-up acme/widgets repository", () => {
    const repos = [
      ...text.matchAll(/(?:api\.github\.com|")\/repos\/([^/"]+\/[^/"]+)/g),
    ].map((m) => m[1]);

    expect(repos.filter((r) => r !== "acme/widgets")).toEqual([]);
  });
});
