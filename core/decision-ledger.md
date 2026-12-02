# Decision Ledger Protocol

Surface explicit trade-offs before material changes (`Which trade-off do you want?`, never `Can I proceed?`).

Apply the active review mode (`D1`, `D2`, or `D3`):
- `D1`: **major** decisions only (architecture, public API/schema/security, new dependencies, irreversible migrations).
- `D2`: **major and medium** decisions (adding implementation strategy, multi-file scope, test/rollback strategy).
- `D3` (**default**): **all material small decisions**, one at a time (`restate -> inspect -> one entry -> wait -> apply -> repeat`).

An approved decision remains approved within its agreed scope unless scope, constraints, or new evidence change. Stop for architecture/dependencies, public APIs/schemas/configs/generated artefacts, deletions/ownership, abstractions/skills/hooks, test/validation/rollback strategy, security/trust boundaries, observability, performance vs simplicity, and broad edits. Do not stop for non-sensitive reads, `rg`/`git diff`, targeted checks, or approved style rules.

Include: `Decision`, `Decision type`, `Context`, `Affected surface`, `Options` (benefit, cost, risk), `Risk check` (architecture, security, maintainability, testing, observability, performance, rollback), `Recommendation`, `Default if you do not choose`, `Validation`, and `Impact`. Load the `decision-ledger` skill for the full template and `Scope Anchors`. Wait for the user's choice before continuing.

On any unasked material decision or contract breach, stop immediately: `Contract breach. Stop. Re-offer options only.`
