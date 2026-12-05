// The ports core talks through. Adapters implement them; core never imports
// an adapter. Issues and PRs share one number space on most git hosts, so
// labels and comments take a plain number for either.

/**
 * How the author of a body or comment relates to the repository, as the git
 * host reports it. Core trusts only OWNER, MEMBER and COLLABORATOR.
 */
export type AuthorAssociation =
  | "OWNER"
  | "MEMBER"
  | "COLLABORATOR"
  | "CONTRIBUTOR"
  | "FIRST_TIME_CONTRIBUTOR"
  | "FIRST_TIMER"
  | "MANNEQUIN"
  | "NONE";

/** A top-level comment, or a review comment on a line of the diff. */
export type Comment = {
  author: string;
  authorAssociation: AuthorAssociation;
  body: string;
};

export type PullRequest = {
  number: number;
  title: string;
  body: string;
  author: string;
  authorAssociation: AuthorAssociation;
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
  author: string;
  authorAssociation: AuthorAssociation;
};

export type GitHost = {
  getPullRequest(number: number): Promise<PullRequest>;
  /** Unified diff of the PR against its base. */
  getPullRequestDiff(number: number): Promise<string>;
  /** Review comments on lines of the PR's diff, oldest first. */
  listReviewComments(number: number): Promise<Comment[]>;
  /**
   * Opens a draft PR from a pushed branch against the default branch and
   * returns its number.
   */
  openDraftPullRequest(request: DraftPullRequest): Promise<number>;
};

export type DraftPullRequest = { head: string; title: string; body: string };

export type TicketTracker = {
  getTicket(number: number): Promise<Ticket>;
  addLabel(number: number, label: string): Promise<void>;
  /** Removing a label that is not there succeeds. */
  removeLabel(number: number, label: string): Promise<void>;
  addComment(number: number, body: string): Promise<void>;
  /** Top-level comments on a ticket or PR, oldest first. */
  listComments(number: number): Promise<Comment[]>;
};

export type CheckResult = {
  passed: boolean;
  /** What the checks printed, for the failure comment. */
  output: string;
};

export type PushRequest = {
  /** Branch on the git host to push to. A new name creates it. */
  branch: string;
  /** Commit the run started from; commits after it are pushed. */
  base: string;
  /** Trailers (e.g. Co-authored-by) every pushed commit must carry. */
  trailers: string[];
};

/** The local checkout the agent works in. */
export type Checkout = {
  /** SHA of the commit checked out. */
  head(): Promise<string>;
  /** Runs the consumer's checks on what is checked out. */
  runChecks(): Promise<CheckResult>;
  /**
   * Adds the trailers to every commit after `base` that lacks them, then
   * pushes. Never force-pushes: a rejected push throws.
   */
  push(request: PushRequest): Promise<void>;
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
