---
name: implement-mode
description: Execute a saved plan from .git/agent-plans/ one step at a time, each commit test-first with its implementation, as local commits that stop at the step's review point for the plan-mode review and explicit user sign-off. Use only when the user explicitly invokes implement-mode or asks to implement a saved plan.
---

# Implement Mode

Use this mode in a fresh session to execute a plan created by `plan-mode`, one step at a time and one commit at a time within it.

## Startup

1. Locate the plan file:
   - Use the path provided by the user, or inspect `$(git rev-parse --git-path agent-plans)` to find the active plan file (or the confirmed fallback path if `.git/` was sandbox-blocked).
   - If multiple plans exist and the user did not specify one, list them and ask which plan to execute.
2. Read the plan completely and verify current `git status` and `HEAD` against the plan's base branch/commit.
3. Treat every entry under `Approved Decisions` as already approved within its agreed scope — do not re-ask settled decisions.
4. If the plan type is `migration`, also load `migration-mode` and follow its implementer rules.
5. Confirm which step the user has authorised. Authorising a step allows local commits for that step only. Record `HEAD` as the step base.

## Step Loop

Within the authorised step, execute **strictly one pending (`[ ]`) commit at a time** in order:

1. **Restate the current commit** (ID, Conventional Commit subject, files, and test case IDs).
2. **Test first:** Write tests for only the test cases the plan assigns to this commit, starting with the one marked to fail first, and run it to confirm it fails for the intended reason (unless the plan records an explicitly approved no-test rationale). Keep the failure line for the report. If a case the plan does not list is needed, stop: that is a plan divergence.
3. **Implement minimally:** Apply only the changes scoped to this commit. Do not work ahead into later commits or perform unrelated cleanup.
4. **Validate:** Run the commit's targeted test, then the repository's relevant format, lint, type-check, and broader tests.
5. **Commit locally:** Stage only this commit's files, so the test lands in the same commit as its implementation, and commit with the planned subject (≤72 chars, no trailing period, no `Co-authored-by:` trailer, no AI/tool attribution). Never push. Update the commit's status in the plan file from `[ ] Pending` to `[x] Committed (<short-sha>)`.
6. **Advance** to the next pending commit in the step.

Stop early only when a precondition fails, a check fails in a way the plan does not cover, or the plan diverges (see below).

## Review Point

After the step's last commit, stop at the step's review point and report:
- the step base, and each commit's SHA and subject;
- each commit's fail-first evidence (the failure line before, the passing run after);
- the validation commands and their results;
- any deviation from the plan, any file changed outside the plan, and anything the plan does not cover.

The reviewer (the `plan-mode` Review Role) treats this report as a claim and reviews the step commit by commit. For each fix-up instruction, make the change, commit it with `git commit --fixup=<sha>` against the commit it belongs to, re-validate, and report again for the next round.

**Do not start the next step until the user explicitly signs off this step** after the review approves it. Then fold the fix-ups in with `git rebase --autosquash <step base>` (Git 2.44 or later), or `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <step base>` on older Git, and confirm that `git rev-parse HEAD^{tree}` still equals the reviewed tree.

## When The User Commits

If the user prefers to run commits themselves, replace step 5's local commit with the exact command (explicit paths, the planned message), and wait for them to run it before starting the next commit. After they run it, confirm `git rev-parse HEAD^{tree}` equals the tree you validated, then update the plan status.

## Handling Plan Divergence

- If codebase reality contradicts the plan, a test reveals an unexpected constraint, or a new material decision arises outside `Approved Decisions`, **stop immediately** and present a Decision Ledger entry before modifying scope or deviating from the plan.
- Update the plan file once the user chooses the updated direction.

## Completion

After the final step is signed off:
1. Run the plan's `Final Verification` checks.
2. Report all created commits (`git log` summary), validations run and residual risks. Push only with the user's explicit approval, and ask whether to remove or retain the plan file under `agent-plans/`.
