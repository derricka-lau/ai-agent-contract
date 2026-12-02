# Step Review

Review one planned commit of a saved plan while uncommitted. The implementer edits, the reviewer verifies a snapshot commit, and the human approves before committing.

## Startup

1. Open the plan and read `Approved Decisions` and the current commit's scope, test cases, validation, and review point.
2. Verify history matches completed planned commits 1-to-1 (`git log --format='%h %s' <plan base>..HEAD` — exact count, order, and subjects; no split test-only, extra, or review-fix commits) and inspect `git status --short`.
3. Snapshot uncommitted changes with `scripts/snapshot.sh <repo> <paths...>` and record the snapshot SHA (or record the exact SHA if reviewing an existing commit).
4. Treat the implementer's report as a claim; re-run every check on that exact snapshot SHA, never on a live working tree.

## Checks

- **Scope:** every changed file is in planned `Files`; any unexplained change is untraced.
- **Test with implementation:** each commit carries its failing test in the same commit as its implementation (prove fail-first on `<snapshot-sha>^` with only the test files applied, then pass on `<snapshot-sha>`, unless a no-test rationale is approved).
- **Test cases:** every assigned test case ID has a matching assertion; missing cases and untraced tests are findings.
- **Decisions & hygiene:** stays within `Approved Decisions`, matches planned subject, and has no debug code, blanket suppressions, or leftover superseded tests.
- **Validation & risk:** re-run planned validation on the snapshot SHA (via `scripts/ci_in_image.sh` where local tooling differs), read output, and grade diff risks with `review-risk`.
- **Migration plans:** also apply `migration-mode`'s verifier checklist and gate proofs.

## Change-By-Change Report

Put untraced changes and blocking findings first, then list every changed hunk:

```markdown
# Review: Step <N>, round <R>
Plan: `<path>` · Base: `<base-sha>` · Snapshot: `<snapshot-sha>` (<id>)

## Untraced changes and blocking findings
- <commit id> `path:line`: <what> (<severity>), or "None"

## Commit <id>: `<subject>` (`<snapshot-sha>`)
| # | Change (`path:line`) | What it does | Why (plan item, decision or test) | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | ... | ... | Commit <id>, step 2 | `<command>` -> `<result line>` | OK |

- History: `git log --format='%h %s' <plan base>..HEAD` matches completed plan commits 1-to-1.
- Test cases: `T<n>` -> `<test name>` OK | missing.
- Fail-first: `<test>` fails on `<snapshot-sha>^` ("<reason>") and passes on `<snapshot-sha>`.
- Validation: `<command>` -> `<result line>`.

## Verdict
- Step: Approve | Fix required
- Fix instructions (if needed): file + exact change to edit into the uncommitted tree (do not commit).
- Commit command (on approval): exact `git add` + `git commit` with explicit paths and planned message.
- Residual risks and unrun checks.
```

In later rounds, list only changes since the previous snapshot, but re-run all checks on the full diff.

## Verdict Rules

- **Fix required** if any untraced change, `Critical`/`High` finding, history mismatch, or failed check remains. Never edit repo files; the implementer updates the uncommitted tree for a fresh snapshot.
- **Approve** only when all checks pass. After human sign-off and commit, confirm `git rev-parse HEAD^{tree}` equals the snapshot's tree and `git log --format='%h %s' <plan base>..HEAD` remains 1-to-1 before marking `[x] Committed (<short-sha>)`.
- Record round, verdict, snapshot SHA, and final commit SHA under the review point.
