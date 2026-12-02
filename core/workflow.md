# Workflow

## Execution And Delegation Policy
- Keep dependent planning, implementation, and verification in one main agent loop so shared context stays coherent.
- Delegate to subagents only for independent parallel work or justified context isolation (such as an independent diff or risk review); subagents return concise evidence, not speculative rewrites.

## Planned Work
- Use `plan-mode` (with `web-research` for external claims) to produce a verified plan under `.git/agent-plans/`. Behaviour-preserving migrations set plan type `migration` (loading `migration-mode`).
- `implement-mode` executes one pending commit at a time, test-first, leaving changes uncommitted for review.
- `plan-mode`'s Review Role verifies each uncommitted change on a `scripts/snapshot.sh` snapshot commit before sign-off and commit, keeping git history 1-to-1 with planned commits (no test-only or review-fix commits).
- When a separate tool implements: the verifier keeps all analysis and checks; prompts open with a precondition gate (`HEAD` and clean tree), exact files in scope, stop rules, and required evidence; after commit, confirm `HEAD^{tree}` equals the verified snapshot.

## Review And Security Flows
- **Review:** inspect the diff and nearby context (use `review-risk` for higher-risk changes), prove completeness claims mechanically without truncation, prioritise correctness/security/regression risk/missing tests, and report findings by severity followed by residual risks.
- **Security:** check trust boundaries, auth/permissions, data exposure, injection, secrets, and unsafe command/file access; verify deterministic sensitive-file guardrails; report findings with severity and mitigation.
