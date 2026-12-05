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

export type GitHost = {
  getPullRequest(number: number): Promise<PullRequest>;
  /** Unified diff of the PR against its base. */
  getPullRequestDiff(number: number): Promise<string>;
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

export type LogEntry = {
  level: "info" | "error";
  event: string;
  [field: string]: unknown;
};

export type Logger = {
  log(entry: LogEntry): void;
};
