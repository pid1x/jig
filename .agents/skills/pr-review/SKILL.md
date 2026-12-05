---
name: pr-review
description: Review a GitHub pull request to a verdict (approve, approve with comments, request changes) and a ready-to-post comment. Use for a PR link or number, or when asked whether a PR can be approved ("freigeben?").
---

# PR review

A two-axis review (Standards and Spec) settled into a verdict and a draft comment. The run ends on one question, *post?*, with nothing else left to ask.

## 0. Read the project's settings

Settings come from the project's agent files: whatever `AGENTS.md`, `CLAUDE.md` and `CLAUDE.local.md` put in context, plus `docs/agents/issue-tracker.md` and `docs/agents/review-conventions.md` where they exist.

| Setting | Default |
|---|---|
| ticket source and how to read it | GitHub issue linked from the PR, else the PR body |
| QA status field on the ticket | none |
| test excludes for the size count | `':!tests' ':!test' ':!**/__tests__/**' ':!**/*.test.*' ':!**/*_test.*' ':!**/*Test.*'` |

Done when each of the three is known, from the project or from the default.

## 1. Check out the PR head

Take `<owner/repo>` from the PR link, or from `gh repo view --json nameWithOwner --jq .nameWithOwner`. Take `<me>` from `gh api user --jq .login`.

```bash
gh pr view <N> --repo <owner/repo> --json number,title,author,headRefName,baseRefName,headRefOid,isDraft,reviews,reviewDecision,body,closingIssuesReferences
git fetch origin +refs/pull/<N>/head:refs/review/pr/<N> <base>
git worktree add --detach <scratchpad>/wt-<N> refs/review/pr/<N>
gh pr checks <N> --repo <owner/repo> --json name,state --jq 'group_by(.state) | map({state: .[0].state, n: length, names: (if .[0].state == "FAILURE" or .[0].state == "QUEUED" or .[0].state == "IN_PROGRESS" then [.[].name] else null end)})'
```

Fetch from the remote that points at `<owner/repo>` (`origin` unless it is a fork setup). Work in the worktree; the checkout you started in stays on its branch, since other runs may share it.

Done when `git -C <scratchpad>/wt-<N> rev-parse HEAD` equals `headRefOid`.

## 2. Review along two axes

**Spec source**, first hit wins:

1. a ticket key in the PR title, branch or body, read as the ticket source setting says: summary, status, description, comments, and the QA field if set
2. `closingIssuesReferences` or a `#N` in the body: `gh issue view <N> --repo <owner/repo> --comments`
3. the PR body, when it states what the change should do

With none of them, Spec reports "no spec available".

**Size** the diff by its production lines:

```bash
git -C <scratchpad>/wt-<N> diff --numstat origin/<base>...HEAD -- . <test excludes> | awk '{s+=$1+$2} END {print s}'
```

- **Under 30 lines:** run both axes inline, Standards then Spec. Sub-agents would cost ~250k tokens to read a diff you already hold.
- **30 lines or more:** with a `code-review` skill installed (in your skill list, or `.claude/skills/code-review/` in the worktree), invoke it from the worktree with fixed point `origin/<base>`. Without one, run the axes as two parallel sub-agents.

The inline path and the sub-agent path both take their briefs from [references/two-axis.md](references/two-axis.md).

Done when Standards and Spec have each reported under their own heading.

## 3. Settle the verdict

Label every finding **blocking** or **comment**. A finding blocks when it is a defect shown on real data, or very likely to hit it; a check that fails because of this diff is one. These are comments:

- unmeasured edge cases ("only if the head changes twice in one request")
- changes an earlier reviewer asked for that the PR body documents
- standards points and smells

Read the review history, the check states and the QA status (if set) before you call anything blocking. A PR that QA tested and that went through review rounds defaults to **approve with comments**.

`reviews` holds only the summaries; the conversation lives in the inline threads and PR comments:

```bash
gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){
  reviewThreads(first:100){nodes{isResolved isOutdated path line comments(first:20){nodes{author{__typename login} body}}}}
  comments(first:50){nodes{author{__typename login} body}}}}}' -F o=<owner> -F r=<repo> -F n=<N> --jq '.data.repository.pullRequest | {threads: [.reviewThreads.nodes[] | {isResolved, isOutdated, at: "\(.path):\(.line)", says: [.comments.nodes[] | select(.author.__typename != "Bot") | "\(.author.login): \(.body[0:300])"]}], comments: [.comments.nodes[] | select(.author.__typename != "Bot") | "\(.author.login): \(.body[0:300])"]}'
```

Match every finding to the thread it meets:

| Thread | Finding becomes |
|---|---|
| open, same point | no new point; if blocking, the draft says "agree with @x on `path:line`" |
| resolved, code changed accordingly | settled, drop it |
| resolved without a code change | re-check; a defect still there keeps its label |
| author declined with a reason | comment, unless the defect shows on real data |
| `isOutdated` | re-judge against the current head |
| none | new, labelled as usual |

An earlier reviewer's blocking point that is still open and still true stays blocking, whoever raised it.

An approval gets merged as it stands. So every comment passes the **merge-as-is** test: the PR is fine if the author never acts on it. A point that has to happen anyway becomes:

- **blocking**, when the PR itself has to change
- **follow-up**, when the work lies outside the PR (a finding in untouched code, a release note, a ticket); the user does it after posting

Verdict: **request changes** with at least one blocking finding, **approve with comments** with comments only, **approve** with nothing to say. When `author.login` is `<me>`, GitHub refuses both approval and change requests, so the verdict goes out as a comment.

Done when every finding carries a label and a thread match (or "new"), every comment passes merge-as-is, and the verdict follows from the labels.

## 4. Draft the comment

**English**, at most ~800 characters, collegial full sentences: each must-settle point in one line with `path:line`, then one closing line on what checks out. The full two-axis report stays in chat. Inline comments need anchors inside a diff hunk; resolve them with `git diff origin/<base>...HEAD --unified=0 | grep '@@'`.

Done when the user has the verdict, the blocking list, the follow-ups and the draft in front of them, and the message ends on *post?*.

## 5. Post on yes

```bash
gh pr review <N> --repo <owner/repo> --approve|--comment|--request-changes --body-file <draft>
```

Draft PRs accept approvals, so a draft keeps its approve verdict. Then `git worktree remove <scratchpad>/wt-<N>` and `git update-ref -d refs/review/pr/<N>`.

Done when the review shows on the PR and the worktree and ref are gone.
