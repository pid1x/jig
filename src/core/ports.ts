// The ports core talks through. Adapters implement them; core never imports
// an adapter. Issues and PRs share one number space on most git hosts, so
// labels and comments take a plain number for either.

export type PullRequest = {
  number: number;
  title: string;
  body: string;
  author: string;
  headRef: string;
  headSha: string;
  baseRef: string;
  /** The head branch lives in another repository than the base. */
  isFork: boolean;
  /** Ticket numbers this PR closes (e.g. via "Closes #3"). */
  closesTickets: number[];
};

export type Ticket = {
  number: number;
  title: string;
  body: string;
};

/** Who a commit names: the git host's user or bot. */
export type GitIdentity = { name: string; email: string };

/** A local commit to push, with the message it must carry. */
export type CommitToPush = { sha: string; message: string };

export type CommitPush = {
  /** Checkout that holds the commits. */
  workdir: string;
  branch: string;
  /** The tip the branch must still have; the commits go on top of it. */
  expectedHead: string;
  /** Oldest first; each is pushed with its message, authored by `author`. */
  commits: CommitToPush[];
  author: GitIdentity;
};

export type GitHost = {
  getPullRequest(number: number): Promise<PullRequest>;
  /** Unified diff of the PR against its base. */
  getPullRequestDiff(number: number): Promise<string>;
  /**
   * Adds commits to a branch without force. Throws if the branch has moved
   * past `expectedHead`, leaving it unchanged.
   */
  pushCommits(push: CommitPush): Promise<void>;
  /** The address that credits a user in a Co-authored-by trailer. */
  noreplyAddress(user: { login: string; id: number }): string;
};

export type TicketTracker = {
  getTicket(number: number): Promise<Ticket>;
  addLabel(number: number, label: string): Promise<void>;
  /** Removing a label that is not there succeeds. */
  removeLabel(number: number, label: string): Promise<void>;
  addComment(number: number, body: string): Promise<void>;
};

export type ModelCredentials = { name: string; value: string };

export type AgentRequest = {
  /** Checkout the agent reads and works in. */
  workdir: string;
  /** Fully rendered prompt; contains the opening output tag. */
  prompt: string;
  /** XML tag the agent wraps its structured output in. */
  outputTag: string;
  model: string;
  credentials: ModelCredentials;
};

export type AgentResult = {
  /** Contents of the last output tag, unparsed. Core validates it. */
  rawOutput: string | undefined;
  /** Commit SHAs the agent made, oldest first. */
  commits: string[];
};

export type Agent = {
  run(request: AgentRequest): Promise<AgentResult>;
};

export type CheckResult = { passed: boolean; output: string };

/** Runs the consumer's own checks in a checkout. */
export type CheckRunner = {
  run(workdir: string): Promise<CheckResult>;
};

export type LogEntry = {
  level: "info" | "error";
  event: string;
  [field: string]: unknown;
};

export type Logger = {
  log(entry: LogEntry): void;
};
