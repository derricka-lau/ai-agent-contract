---
name: implement-mode
description: Execute a saved plan from .git/agent-plans/ one commit at a time, test-first with its implementation, leaving changes uncommitted at the review point for the plan-mode review and explicit user sign-off before committing. Use only when the user explicitly invokes implement-mode or asks to implement a saved plan.
---

# Implement Mode

Execute a `plan-mode` plan in a fresh session, strictly one planned commit at a time, leaving changes uncommitted until review and sign-off so git history matches the plan 1-to-1.

## Startup

1. Locate the plan file (user path or `$(git rev-parse --git-path agent-plans)`; ask if multiple exist).
2. Read the plan completely and verify `git status` and `HEAD` against the plan's base/previous commit.
3. Treat `Approved Decisions` as settled within scope. If plan type is `migration`, also load `migration-mode`.
4. Confirm which pending commit is authorised. Do not run `git commit` or `git push`.

## Step Loop

Execute **strictly one pending (`[ ]`) commit at a time** in order:

1. **Restate** the commit ID, subject, files, and assigned test case IDs.
2. **Test first:** write tests for only the test cases the plan assigns to this commit, run the fail-first case and keep its failure line (unless a no-test rationale is approved). Any unlisted case is a plan divergence.
3. **Implement minimally:** edit only scoped files so the test lands in the same commit as its implementation.
4. **Validate:** run the targeted test, then format, lint, type-check, and broader tests.
5. **Leave changes uncommitted and stop:** do not run `git commit`, do not tick the plan, and never push. Stop at the step's review point with:
   - base `HEAD`, commit ID/subject, and `git status --short`;
   - fail-first and passing evidence plus validation results;
   - the exact proposed commit command (explicit paths and planned message);
   - any deviation or uncovered issue.

## Review And Sign-Off

- The `plan-mode` Review Role verifies the uncommitted tree via `plan-mode/scripts/snapshot.sh`. Apply any fix instructions into the same uncommitted tree and re-validate — never create extra review-fix or test-only commits.
- **Do not start the next commit until this one lands, and do not start the next step until the user explicitly signs off.**
- After approval and sign-off, once committed (by the user or when explicitly authorised), confirm `git rev-parse HEAD^{tree}` equals the verified snapshot's tree, update the plan from `[ ] Pending` to `[x] Committed (<short-sha>)`, and only then advance. Never push unless asked.

## Plan Divergence And Completion

- If reality contradicts the plan or a new material decision arises outside `Approved Decisions`, stop and present a Decision Ledger entry before changing scope, then update the plan.
- After the final commit lands, run `Final Verification`, report `git log` (confirming 1-to-1 match with the plan), validations, and residual risks, and ask whether to keep or remove the plan file.
