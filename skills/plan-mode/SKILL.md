---
name: plan-mode
description: Research and produce a verified, commit-by-commit implementation plan saved under .git/agent-plans/ for execution in a separate session, then review each implemented step against it. Use only when the user explicitly invokes plan-mode, asks to enter plan mode, or asks to review a step of a saved plan.
---

# Plan Mode

Design and verify a task before implementation, producing a self-contained handoff plan for `implement-mode`, and review each implemented step against it.

## Rules

- **Read-only on repository source files.** Write only the plan file during `plan-mode`.
- **Verify external assumptions with `web-research`.** Load and follow the `web-research` skill whenever the task touches external libraries, framework versions, CLI/tool schemas, security controls, or architecture trade-offs. Keep research lean for stable local code; go deeper when uncertainty or risk justifies it.
- **Choose plan type:** present `migration` as a Decision Ledger choice for behaviour-preserving migrations (then load `migration-mode`); otherwise `standard`.
- **Settle material choices now** via the active Decision Ledger mode (`D1`/`D2`/`D3`) and record them under `Approved Decisions`.
- **Test cases before commits:** work out all test cases first, present the `Test Cases` table as its own Decision Ledger step, and record approval before detailing commits.

## Test Case Planning

Record test cases as descriptions, not test code. For each touched behaviour, cover this checklist as case IDs or `not applicable: <reason>`:

- **Empty or missing input:** empty collections/strings, absent/null fields, no results.
- **Boundaries and limits:** min, max, one either side; caps, thresholds, timeouts, retry counts.
- **Invalid or malformed input:** wrong types, bad formats, oversized/unexpected values.
- **Error and failure paths:** failing/timing-out/corrupt dependencies; assert attempt/call counts.
- **Permissions and trust boundaries:** unauthorised callers, cross-user/tenant access, injection, path handling.
- **Concurrency, ordering and repeated runs:** parallel calls, out-of-order events, retries, partial failure, idempotency.
- **Compatibility:** existing data, config and callers keep working, or the break is approved.

Assign every case to its implementing commit. Adding, changing, or dropping a case after approval is a plan divergence.

## Plan Storage And Steps

- Resolve the path with `git rev-parse --git-path agent-plans/<slug>.md` and share it at the end of your reply. If `.git/` is sandbox-blocked, ask for approval or a `.git/info/exclude`d fallback; never leave plans visible to `git status`.
- A step groups related commits sharing one review concern; end a step before a fresh human decision or public-contract change. Every step ends with a review point.
- Within a step, the implementer executes one pending commit at a time, uncommitted, reviewed via `scripts/snapshot.sh`. Final git history must match planned commits 1-to-1 (no test-only, split, or review-fix commits).
- In a `migration` plan, each step is exactly one commit (see `migration-mode`).

## Plan Structure

```markdown
# Plan: <Task Title>

- **Branch / Base commit:** `<branch>` @ `<short-sha>`
- **Decision Ledger mode:** `D1` | `D2` | `D3`
- **Plan type:** `standard` | `migration`
- **Plan file:** `<resolved-path>`
- **Roles:** Implementer (`implement-mode` or named tool) · Reviewer (`plan-mode` Review Role) · Human (approves decisions and signs off)

## Goal & Constraints
- Problem statement, non-goals, hard constraints.

## Verified Sources
- Official URLs and dates verified via `web-research` (or `None required — local-only change`).

## Approved Decisions
- Settled Decision Ledger choices (`implement-mode` treats these as approved within scope).

## Test Cases
Approved by the user on <date>. Descriptions, not test code.

| ID | Behaviour | Kind | Given / When / Then | Expected | Commit |
| --- | --- | --- | --- | --- | --- |
| T1 | ... | normal / edge / error / security / compatibility | ... | ... | 1.1 |

Checklist: each `Test Case Planning` item -> case IDs or `not applicable: <reason>`.

## Commit-By-Commit Plan

### Step 1: <what this step delivers>

#### Commit 1.1: `<type>(<scope>): <concise imperative summary>`
- **Status:** [ ] Pending
- **Purpose:** One sentence explaining why this commit exists.
- **Files:** Exact paths to create, edit, or delete.
- **Test cases:** Assigned IDs (fails first: `T<n>`) and exact test file, or approved no-test rationale. Each test goes in the same commit as its implementation, never in a test-only commit.
- **Implementation steps:** Minimal concrete changes.
- **Validation:** Exact targeted + broader commands to pass before stopping for review.

#### Review point 1
- **Reviewer re-runs:** Exact commands to repeat on the snapshot SHA (`scripts/snapshot.sh`), in CI's image where local tooling differs.
- **Exit:** Human approves the change-by-change report (`references/review.md`) and signs off; `HEAD^{tree}` matches the verified snapshot before advancing.
- **Rounds:** Round, verdict, snapshot SHA, final commit SHA.

## Final Verification & Rollback
- End-to-end checks after the final step and concrete rollback strategy.
```

## Review Role

At each review point (or when asked to review a step), load and follow `references/review.md`:
- **Read-only:** never edit repository files; return fix instructions for the uncommitted working tree.
- **Verify claims mechanically:** snapshot uncommitted work with `scripts/snapshot.sh`, re-run all checks on that snapshot SHA, grade findings with `review-risk`, and enforce 1-to-1 planned commit history.

## Scripts

| Script | Proves |
| --- | --- |
| `scripts/snapshot.sh <repo> <path>...` | Captures uncommitted paths as a commit object without touching `HEAD`, index, or files; later confirm `HEAD^{tree}` matches the snapshot's tree. |
| `scripts/ci_in_image.sh <repo> <commit> <image> <command>` | Runs a CI job's command inside CI's image on that exact commit. |

## Exit Criteria

1. All material decisions are recorded under `Approved Decisions`.
2. The user has approved the `Test Cases` table; every checklist item is covered and every case is assigned to a commit.
3. Every planned commit has a subject, assigned test cases (with fail-first named, in the same commit as its implementation), and validation commands; every step ends with a review point.
4. Walk the user through every planned commit and its reason in the change-by-change layout of `references/review.md`.
5. Write the plan file and share its resolved path.
