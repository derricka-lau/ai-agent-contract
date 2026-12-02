# Step Review

Review one planned commit (or step) of a saved plan before it is committed. The implementer edits and leaves changes uncommitted, the reviewer verifies a snapshot of the uncommitted working tree, and the human approves before committing. Give one report per round, laid out change by change, so the human can review every change too.

## Startup

1. Open the plan. Read `Approved Decisions`, the commit's scope (purpose, files, first failing test, validation) and its review point.
2. Verify `HEAD` matches the expected base commit and inspect `git status --short` so every modified or untracked file is accounted for.
3. Snapshot the uncommitted changes with `scripts/snapshot.sh <repo> <paths...>` and record the snapshot SHA. (If reviewing an already-created commit, record its exact commit SHA instead.)
4. Treat the implementer's report as a claim. Re-run everything yourself on that exact snapshot SHA.

## Checks For Each Commit

Run every check on the exact snapshot SHA (or commit SHA), never on a live working tree that may have moved on.

- **Scope:** every changed file is in the commit's planned `Files`. A change that no plan item, approved decision or test explains is untraced.
- **Test with implementation:** each commit carries its failing test in the same commit as its implementation. Prove it failed first: on the parent commit (`<snapshot-sha>^`), with only the commit's test files applied, the test fails for the intended reason; on `<snapshot-sha>`, it passes. An approved no-test rationale in the plan replaces this check.
- **Test cases:** every test case ID the plan assigns to the commit has a test in that snapshot that asserts the expected result. A missing case is a finding, and a test with no case ID is untraced.
- **Decisions:** the change stays within `Approved Decisions`. A new material choice made silently is a finding.
- **Subject and hygiene:** the proposed subject equals the planned subject, and there are no debug statements, commented-out code, blanket suppressions or superseded tests left behind.
- **Validation:** re-run the commit's planned validation commands on that snapshot SHA. Use `scripts/ci_in_image.sh` wherever local tooling may differ from CI, and read the output as well as the exit status.
- **Risk:** apply the `review-risk` checklist to the snapshot's diff and grade findings with its severity rubric.
- **Migration plans:** when the plan type is `migration`, also apply `migration-mode`'s verifier checklist and the proofs its gates require.

## Change-By-Change Report

Put untraced changes and blocking findings first, so they cannot be missed. Then list every changed hunk in exactly one row:

```markdown
# Review: Step <N>, round <R>
Plan: `<path>` · Base: `<base-sha>` · Snapshot: `<snapshot-sha>` (<id>)

## Untraced changes and blocking findings
- <commit id> `path:line`: <what> (<severity>), or "None"

## Commit <id>: `<subject>` (`<snapshot-sha>`)
| # | Change (`path:line`) | What it does | Why (plan item, decision or test) | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | ... | ... | Commit <id>, implementation step 2 | `<command>` -> `<result line>` | OK |

- Test cases: `T<n>` -> `<test name>` OK | missing, for each case assigned to this commit.
- Fail-first: `<test>` fails on `<snapshot-sha>^` with "<reason>" and passes on `<snapshot-sha>`.
- Validation: `<command>` -> `<result line>`.
- Commit verdict: Approve | Fix required

## Verdict
- Step: Approve | Fix required
- Fix instructions for the implementer: one per finding, naming the commit ID, the file, and the exact change to edit into the uncommitted working tree (do not commit).
- Commit command (on approval): exact `git add` and `git commit` command with explicit paths and the planned message.
- Residual risks and checks not run.
```

In later rounds, list only the changes since the previous snapshot, but re-run every check on the full uncommitted diff.

## Verdict Rules

- **Fix required** while any untraced change, `Critical` or `High` finding, or failed check remains. The reviewer never edits repository files; the implementer updates the uncommitted working tree in place and the next round starts on a fresh snapshot.
- **Approve** only when every check passes. The human then signs off and commits (or explicitly authorises the implementer to run the exact commit command). Afterwards, confirm `git rev-parse HEAD^{tree}` equals the verified snapshot's tree before updating the plan status to `[x] Committed (<short-sha>)`.
- Record the round, verdict, snapshot SHA and final commit SHA under the review point in the plan.
