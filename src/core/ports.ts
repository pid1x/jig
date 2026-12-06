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

/** Who a commit names: the git host's user or bot. */
export type GitIdentity = { name: string; email: string };

/** A local commit to push, with the message it must carry. */
export type CommitToPush = { sha: string; message: string };

/** A comment on one line of a PR's diff, on the new side of the file. */
export type LineComment = { path: string; line: number; body: string };

export type CommitPush = {
  /** Checkout that holds the commits. */
  workdir: string;
  branch: string;
  /**
   * The tip the branch must still have; the commits go on top of it.
   * Undefined for a new branch: the commits go on the first one's parent.
   */
  expectedHead: string | undefined;
  /** Oldest first; each is pushed with its message, authored by `author`. */
  commits: CommitToPush[];
  author: GitIdentity;
};

export type GitHost = {
  getPullRequest(number: number): Promise<PullRequest>;
  /** Numbers of the open PRs that close this ticket. Merged or closed PRs do not count. */
  listOpenPullRequestsClosing(ticket: number): Promise<number[]>;
  /** Unified diff of the PR against its base. */
  getPullRequestDiff(number: number): Promise<string>;
  /** Review comments on lines of the PR's diff, oldest first. */
  listReviewComments(number: number): Promise<Comment[]>;
  /**
   * Adds commits to a branch without force. Throws if the branch has moved
   * past `expectedHead`, leaving it unchanged.
   */
  pushCommits(push: CommitPush): Promise<void>;
  /**
   * Posts one review on the PR's latest commit holding these comments. Each
   * line must be part of the PR's diff. Posting no comments sends nothing.
   */
  addReviewComments(number: number, comments: LineComment[]): Promise<void>;
  /** Marks a draft PR ready for review; a ready PR stays as it is. */
  markReady(number: number): Promise<void>;
  /** The address that credits a user in a Co-authored-by trailer. */
  noreplyAddress(user: { login: string; id: number }): string;
  /**
   * Opens a draft PR from a pushed branch against the default branch and
   * returns its number.
   */
  openDraftPullRequest(request: DraftPullRequest): Promise<number>;
  /**
   * Every path the local commits add, change or delete; a rename counts as
   * both its paths.
   */
  changedPaths(request: ChangedPathsRequest): Promise<string[]>;
  /**
   * Every path in the checkout that no commit holds: tracked changes, staged
   * or not, and untracked files git does not ignore.
   */
  uncommittedPaths(workdir: string): Promise<string[]>;
};

export type ChangedPathsRequest = {
  /** Checkout that holds the commits. */
  workdir: string;
  /** Commit SHAs, oldest first. */
  commits: string[];
};

export type DraftPullRequest = { head: string; title: string; body: string };

export type TicketTracker = {
  getTicket(number: number): Promise<Ticket>;
  /** Whether the ticket is still open. */
  isOpen(number: number): Promise<boolean>;
  addLabel(number: number, label: string): Promise<void>;
  /** Removing a label that is not there succeeds. */
  removeLabel(number: number, label: string): Promise<void>;
  addComment(number: number, body: string): Promise<void>;
  /** Top-level comments on a ticket or PR, oldest first. */
  listComments(number: number): Promise<Comment[]>;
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
