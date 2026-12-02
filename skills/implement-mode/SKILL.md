---
name: implement-mode
description: Execute a saved plan from .git/agent-plans/ one commit at a time, test-first with its implementation, leaving changes uncommitted at the review point for the plan-mode review and explicit user sign-off before committing. Use only when the user explicitly invokes implement-mode or asks to implement a saved plan.
---

# Implement Mode

Use this mode in a fresh session to execute a plan created by `plan-mode`, one step at a time and strictly one planned commit at a time within it, leaving changes uncommitted until review and sign-off.

## Startup

1. Locate the plan file:
   - Use the path provided by the user, or inspect `$(git rev-parse --git-path agent-plans)` to find the active plan file (or the confirmed fallback path if `.git/` was sandbox-blocked).
   - If multiple plans exist and the user did not specify one, list them and ask which plan to execute.
2. Read the plan completely and verify current `git status` and `HEAD` against the plan's base branch/commit.
3. Treat every entry under `Approved Decisions` as already approved within its agreed scope — do not re-ask settled decisions.
4. If the plan type is `migration`, also load `migration-mode` and follow its implementer rules.
5. Confirm which step and pending commit the user has authorised. Record `HEAD` as the base commit. Do not run `git commit` or `git push`.

## Step Loop

Within the authorised step, execute **strictly one pending (`[ ]`) commit at a time** in order:

1. **Restate the current commit** (ID, subject, files, and test case IDs).
2. **Test first:** Write tests for only the test cases the plan assigns to this commit, starting with the one marked to fail first, and run it to confirm it fails for the intended reason (unless the plan records an explicitly approved no-test rationale). Keep the failure line for the report. If a case the plan does not list is needed, stop: that is a plan divergence.
3. **Implement minimally:** Apply only the changes scoped to this commit so the test lands in the same commit as its implementation. Do not work ahead into later commits or perform unrelated cleanup.
4. **Validate:** Run the commit's targeted test, then the repository's relevant format, lint, type-check, and broader tests.
5. **Leave changes uncommitted and stop:** Do not run `git commit`, do not mark the commit complete in the plan file, and never push. Present the exact proposed commit message and commit command (explicit paths, planned subject and body) and stop at the step's review point.

Stop early when a precondition fails, a check fails in a way the plan does not cover, or the plan diverges (see below).

## Review Point

Stop at the step's review point with the commit's changes uncommitted and report:
- the base commit (`HEAD`), the planned commit ID and subject, and the exact files changed (`git status --short`);
- the fail-first evidence (the failure line before, the passing run after);
- the validation commands and their results;
- the exact proposed commit command (explicit paths and planned message);
- any deviation from the plan, any file changed outside the plan, and anything the plan does not cover.

The reviewer (the `plan-mode` Review Role) treats this report as a claim, snapshots the uncommitted working tree with `plan-mode/scripts/snapshot.sh`, and verifies every check on that snapshot SHA. For each fix instruction, edit the same uncommitted working tree in place, re-validate, and report again for the next review round without creating extra commits.

**Do not start the next commit until this commit lands, and do not start the next step until the user explicitly signs off** after the review approves it.

## Committing After Sign-Off

Once the review approves and the user signs off:
- The user runs the exact commit command (explicit paths and planned message), or explicitly authorises you to run it. Never push unless explicitly asked.
- Confirm that `git rev-parse HEAD^{tree}` equals the tree of the verified snapshot commit, then update the commit's status in the plan file from `[ ] Pending` to `[x] Committed (<short-sha>)`.
- Only then advance to the next pending commit.

## Handling Plan Divergence

- If codebase reality contradicts the plan, a test reveals an unexpected constraint, or a new material decision arises outside `Approved Decisions`, **stop immediately** and present a Decision Ledger entry before modifying scope or deviating from the plan.
- Update the plan file once the user chooses the updated direction.

## Completion

After the final step is signed off and committed:
1. Run the plan's `Final Verification` checks.
2. Report all created commits (`git log` summary), validations run and residual risks. Push only with the user's explicit approval, and ask whether to remove or retain the plan file under `agent-plans/`.
