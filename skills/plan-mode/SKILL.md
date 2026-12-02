---
name: plan-mode
description: Research and produce a verified, commit-by-commit implementation plan saved under .git/agent-plans/ for execution in a separate session, then review each implemented step against it. Use only when the user explicitly invokes plan-mode, asks to enter plan mode, or asks to review a step of a saved plan.
---

# Plan Mode

Use this mode to design and verify a task before implementation, producing a self-contained handoff plan for `implement-mode` in a separate session. The same mode reviews each implemented step against the plan.

## Rules

- **Read-only on repository source files.** Do not modify application code, tests, or tracked configuration during `plan-mode`. Only write the plan file.
- **Verify external assumptions with `web-research`.** Load and follow the `web-research` skill whenever the task touches external libraries, framework versions, CLI/tool schemas, security controls, or architecture trade-offs. Keep research lean for stable local code; go deeper when uncertainty or risk justifies it.
- **Choose the plan type.** If the task must keep behaviour while changing how the system is built (framework, SDK, language or runtime version, data store, platform or structure), present plan type `migration` as a Decision Ledger choice. Once it is approved, load `migration-mode` and add its gates and bookkeeping to the plan. Otherwise the plan type is `standard`.
- **Settle material choices now.** Surface material engineering decisions through the active Decision Ledger mode (`D1`/`D2`/`D3`) during planning so `implement-mode` can execute without re-asking settled choices.
- **Test cases before commits.** Work out every test case, edge cases included, before detailing the commits. Present the `Test Cases` table to the user as its own Decision Ledger step and record their approval.

## Test Case Planning

Record test cases as descriptions, not test code. For each behaviour the change touches, go through this checklist and record each item as one or more case IDs, or as `not applicable: <reason>`:

- **Empty or missing input:** empty collections and strings, absent or null fields, no results.
- **Boundaries and limits:** minimum, maximum and one either side; every cap, threshold, timeout and retry count.
- **Invalid or malformed input:** wrong types, bad formats, oversized or unexpected values.
- **Error and failure paths:** a dependency failing, timing out or returning nonsense. Assert attempt or call counts, so an unscripted failure cannot satisfy the test.
- **Permissions and trust boundaries:** unauthorised callers, access across users or tenants, injection and path handling.
- **Concurrency, ordering and repeated runs:** parallel calls, out-of-order events, retries, partial failure, and running twice with the same result.
- **Compatibility:** existing data, configuration and callers keep working, or the break is an approved decision.

Assign every case to the commit that implements it. Adding, changing or dropping a case after approval is a plan divergence.

## Plan Storage

1. Resolve the plan path safely (works in normal repos, worktrees, and submodules):
   - Run `git rev-parse --git-path agent-plans/<slug>.md` (use a short kebab-case `<slug>`).
   - Also maintain or note the exact resolved path at the end of your reply so the next session can open it directly.
2. If the active tool's sandbox blocks writing inside `.git/`, stop and ask the user to either approve writing to that `.git/` path or confirm a local untracked fallback (such as `.agent-plans/<slug>.md` excluded in `.git/info/exclude`). Never leave an untracked plan file exposed to `git status`.

## Steps

- A step groups related commits that share one review concern. End a step before any commit that needs a fresh human decision or changes a public contract (API, schema, configuration or generated output).
- Within a step, the implementer executes one pending commit at a time and leaves changes uncommitted for review via `scripts/snapshot.sh`. Each commit lands only after review approval and human sign-off.
- Every step ends with a review point.
- In a `migration` plan, each step is exactly one commit (see `migration-mode`).

## Plan Structure

Write the plan file with these exact sections:

```markdown
# Plan: <Task Title>

- **Branch / Base commit:** `<branch>` @ `<short-sha>`
- **Decision Ledger mode:** `D1` | `D2` | `D3`
- **Plan type:** `standard` | `migration`
- **Plan file:** `<resolved-path>`
- **Roles:** Implementer: `implement-mode` in a fresh session, or a named external tool · Reviewer: `plan-mode` Review Role · Human: approves decisions and signs off each step

## Goal & Constraints
- Concise problem statement, non-goals, and hard constraints.

## Verified Sources
- External/official claims verified via `web-research` with URLs and publication/access dates (or `None required — local-only change`).

## Approved Decisions
- Record every Decision Ledger choice settled during planning so `implement-mode` treats them as approved within scope.

## Test Cases
Approved by the user on <date>. Descriptions, not test code.

| ID | Behaviour | Kind | Given / When / Then | Expected | Commit |
| --- | --- | --- | --- | --- | --- |
| T1 | ... | normal / edge / error / security / compatibility | ... | ... | 1.1 |

Checklist: each item from `Test Case Planning` -> case IDs, or `not applicable: <reason>`.

## Commit-By-Commit Plan

### Step 1: <what this step delivers>

#### Commit 1.1: `<type>(<scope>): <concise imperative summary>`
- **Status:** [ ] Pending
- **Purpose:** One sentence explaining why this commit exists.
- **Files:** Exact paths to create, edit, or delete.
- **Test cases:** Case IDs from `Test Cases` (fails first: `T<n>`) and the exact test file each one lands in, or an approved no-test rationale. Each test goes in the same commit as its implementation, never in a test-only commit.
- **Implementation steps:** Minimal concrete changes.
- **Validation:** Exact targeted + broader commands to pass before stopping for review.

#### Review point 1
- **Reviewer re-runs:** Exact commands to repeat on the snapshot SHA (`scripts/snapshot.sh`), in CI's image where local tooling may differ.
- **Exit:** The human approves the change-by-change report (`references/review.md`) and commits (or explicitly authorises the commit); `HEAD^{tree}` matches the verified snapshot before advancing.
- **Rounds:** Round, verdict, snapshot SHA and final commit SHA, recorded as each review finishes.

(Repeat for each step and commit; every commit must be small, single-purpose and independently reviewable.)

## Final Verification & Rollback
- End-to-end checks to run after the final step's review.
- Concrete rollback strategy for schema, config, or generated-output changes.
```

## Review Role

Run this role at each review point, in this session or a fresh one, or when the user asks to review a step of a saved plan. Load `references/review.md` and follow it.

- **Read-only.** The reviewer never edits repository files. Fixes go back to the implementer as instructions to update the uncommitted working tree.
- **The implementer's report is a claim.** Snapshot the uncommitted working tree with `scripts/snapshot.sh` and re-run every check on that exact snapshot SHA.
- **Every change with its reason.** Lay the report out commit by commit and change by change, so the human can review it too. A change that no plan item explains is a finding.
- **One severity rubric.** Grade findings with `review-risk`.

## Scripts

General verification scripts for checking an implementer's work. They need only git, plus Docker for `ci_in_image.sh`. `migration-mode` uses them too.

| Script | Proves |
| --- | --- |
| `scripts/snapshot.sh <repo> <path>...` | Records the working tree as a commit object without touching HEAD, the index or the files. Verify uncommitted work against this, and later confirm that `git rev-parse HEAD^{tree}` equals the snapshot's tree. |
| `scripts/ci_in_image.sh <repo> <commit> <image> <command>` | Runs a CI job's command inside CI's image on exactly that commit. Read the output as well as the exit status. |

## Exit Criteria

Before ending the planning session, confirm:
1. All material decisions for the plan are settled and recorded under `Approved Decisions`.
2. The user has approved the `Test Cases` table. Every checklist item has case IDs or `not applicable: <reason>`, and every case is assigned to a commit.
3. Every planned commit has a subject, its test cases with the first failing one named (or an approved no-test rationale) in the same commit as its implementation, and a verification command. Every step ends with a review point.
4. Walk the user through every planned commit and its reason, step by step, in the change-by-change layout of `references/review.md`, with planned files and changes in place of diffs.
5. The plan file is written and its exact path is shared with the user for the `implement-mode` session.
