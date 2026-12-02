# Step Review

Review one step of a saved plan: the commits between the previous review point and this one. The implementer edits, the reviewer verifies, and the human approves. Give one report per step per round, laid out commit by commit, so the human can review every change too.

## Startup

1. Open the plan. Read `Approved Decisions`, the step's commits (purpose, files, first failing test, validation) and its review point.
2. Match the history to the plan: `git log --format='%h %s' <step base>..HEAD` must list one commit per planned commit ID, in order, with the planned subjects. Record the step base and every commit's exact SHA.
3. Check that the working tree is clean. If the human asked you to review uncommitted fixups, snapshot them with `scripts/snapshot.sh` and review that commit instead.
4. Treat the implementer's report as a claim. Re-run everything yourself.

## Checks For Each Commit

Run every check on the exact commit SHA, never on a working tree that may have moved on.

- **Scope:** every changed file is in the commit's planned `Files`. A change that no plan item, approved decision or test explains is untraced.
- **Test with implementation:** each commit carries its failing test in the same commit as its implementation. Prove it failed first: on the parent commit, with only the commit's test files applied, the test fails for the intended reason; on the commit itself, it passes. An approved no-test rationale in the plan replaces this check.
- **Test cases:** every test case ID the plan assigns to the commit has a test in that commit that asserts the expected result. A missing case is a finding, and a test with no case ID is untraced.
- **Decisions:** the commit stays within `Approved Decisions`. A new material choice made silently is a finding.
- **Subject and hygiene:** the subject equals the planned Conventional Commit subject (72 characters or fewer, no trailing period), and there is no AI or tool attribution. There are also no debug statements, commented-out code, blanket suppressions or superseded tests left behind.
- **Validation:** re-run the commit's planned validation commands on that SHA. Use `scripts/ci_in_image.sh` wherever local tooling may differ from CI, and read the output as well as the exit status.
- **Risk:** apply the `review-risk` checklist to the commit's diff and grade findings with its severity rubric.
- **Migration plans:** when the plan type is `migration`, also apply `migration-mode`'s verifier checklist and the proofs its gates require.

## Change-By-Change Report

Put untraced changes and blocking findings first, so they cannot be missed. Then list every changed hunk in exactly one row:

```markdown
# Review: Step <N>, round <R>
Plan: `<path>` · Step base: `<sha>` · Commits: `<sha>` <id>, `<sha>` <id>

## Untraced changes and blocking findings
- <commit id> `path:line`: <what> (<severity>), or "None"

## Commit <id>: `<subject>` (`<sha>`)
| # | Change (`path:line`) | What it does | Why (plan item, decision or test) | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | ... | ... | Commit <id>, implementation step 2 | `<command>` -> `<result line>` | OK |

- Test cases: `T<n>` -> `<test name>` OK | missing, for each case assigned to this commit.
- Fail-first: `<test>` fails on `<sha>^` with "<reason>" and passes on `<sha>`.
- Validation: `<command>` -> `<result line>`.
- Commit verdict: Approve | Fix required

(Repeat for every commit in the step.)

## Verdict
- Step: Approve | Fix required
- Fix-up instructions for the implementer: one per finding, naming the commit ID, the file, the exact change and `git commit --fixup=<sha>`.
- Residual risks and checks not run.
```

In later rounds, list for each commit only the changes since the previous round, but re-run every check on the whole step.

## Verdict Rules

- **Fix required** while any untraced change, `Critical` or `High` finding, or failed check remains. The reviewer never edits repository files; the implementer applies the fix-up instructions and the next round starts.
- **Approve** only when every commit is approved. The human then signs off the step. After the implementer autosquashes the fix-ups (see `implement-mode`), confirm that `HEAD^{tree}` equals the tree you reviewed in the last round.
- Record the round, the verdict and the commit SHAs under the step's review point in the plan.
