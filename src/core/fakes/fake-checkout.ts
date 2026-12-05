// An in-memory checkout. The fake agent commits into it; a push hands the
// commits after the base, with their trailers, to the fake git host.

import type { Checkout } from "../ports.js";

export type FakeCommit = { sha: string; message: string };

/** The receiving side of a push, e.g. the fake GitHub's `remote`. */
export type FakeRemote = {
  receive(branch: string, commits: FakeCommit[]): void;
};

export type FakeCheckoutOptions = {
  remote: FakeRemote;
  checksPass?: boolean;
  checksOutput?: string;
};

export const createFakeCheckout = ({
  remote,
  checksPass = true,
  checksOutput = "",
}: FakeCheckoutOptions) => {
  const commits: FakeCommit[] = [{ sha: "base", message: "Base" }];
  const checkout: Checkout = {
    async head() {
      return commits.at(-1)?.sha ?? "base";
    },
    async runChecks() {
      return { passed: checksPass, output: checksOutput };
    },
    async push({ branch, base, trailers }) {
      const after = commits.slice(commits.findIndex((c) => c.sha === base) + 1);
      remote.receive(
        branch,
        after.map((c) => {
          const missing = trailers.filter((t) => !c.message.includes(t));
          if (missing.length === 0) return c;
          return { ...c, message: `${c.message}\n\n${missing.join("\n")}` };
        })
      );
    },
  };
  return {
    ...checkout,
    /** Commits on top of what is checked out, as the agent would. */
    commit(message: string): string {
      const sha = `c${commits.length}`;
      commits.push({ sha, message });
      return sha;
    },
    /** SHAs of every commit made with `commit`, oldest first. */
    commits: () => commits.slice(1).map((c) => c.sha),
  };
};
