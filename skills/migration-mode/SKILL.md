---
name: migration-mode
description: Run a behaviour-preserving migration of any kind (framework, SDK, language or runtime version, database, UI framework, API version, platform or architecture), in any language, commit by commit, with a pinned baseline, mutation-proven tests, framework probes, parity checks and mechanical proofs for every move and deletion. Use only when plan-mode sets the plan type to migration, or when the user explicitly invokes migration-mode or asks for a migration that must preserve behaviour.
---

# Migration Mode

Change how a system is built without changing what it does, except for changes the user approves one at a time. This works for any language and framework: the gates are universal, and every proof is defined as a contract (`references/proof-contracts.md`). It is a sub-role of `plan-mode`: when a plan's type is `migration`, `plan-mode` loads it for planning and review, and `implement-mode` or an external implementer follows its implementer rules.

## Non-Negotiables

- **The baseline decides behaviour.** The source of truth is the baseline commit's code and tests. An old plan, a doc or notes from an earlier attempt are not. Record the baseline SHA in the plan.
- **Never bend a pin.** Never edit a pinned expectation to make new code pass. An expectation changes only in its own commit, after an approved Decision Ledger entry, and the flipped test must first fail for the intended reason.
- **One purpose per commit:** pins, cutover, each intentional change, each move, each deletion, each dependency or configuration change.
- **Evidence or it did not happen.** Every "identical", "only imports", "unused", "passes" or "noise" claim names the tool output that proves it. Never truncate evidence (no `head` on completeness checks), and use word-boundary (`\b`) patterns in every search.
- **Prove the proofs.** Before a proof tool's verdict counts, run it on a known-good fixture (it must pass) and on a known-bad fixture for each failure it claims to catch (it must fail). This applies to bundled scripts and to proofs written for a stack.
- **CI's environment, not your machine.** Run every job the change triggers in CI's own image or toolchain, on an exact snapshot. Parse the results, not just exit codes.
- **Keep evidence until it has been analysed:** containers, logs, captures and dumps.
- **Raise improvements proactively.** Finding outdated patterns, native framework features that replace custom code, a scattered layout, unused or undeclared dependencies and dead code is your job. Surface each one as a Decision Ledger entry before the user has to ask.

## Roles When Another Agent Or Tool Implements

- **Verifier (you):** inventories, behaviour mappings, framework research, probes, mutation runs, proofs, parity checks, CI and live comparisons. Never hand analysis-only work to the implementer.
- **Implementer:** repository edits only, one prompt at a time, using `references/implementer-prompt.md`. Every prompt has a precondition gate: the expected HEAD and a clean tree.
- **User:** approves decisions and commits. Give exact commit commands with explicit paths. Afterwards, confirm that `git rev-parse HEAD^{tree}` equals the tree of the snapshot you verified.
- **Treat the implementer's report as a claim.** Re-run every check yourself on `plan-mode/scripts/snapshot.sh` output.
- **Cadence:** in a migration plan, each step is exactly one commit: one implementer prompt, one review round per paste-back, and the user commits after approval. Never batch several migration commits into one step.

## Gates

Each gate's exit condition must hold before the next gate starts.

1. **G0 Baseline:**
   - the baseline SHA, CI's images or toolchains, and a rollback artefact (for example a tagged build of the baseline);
   - the entry points, and a working live-comparison harness;
   - the migration types involved; load `references/migration-types.md` for their extra inventory rows and proofs.
2. **G1 Inventory:** a table row for every item below, each naming the test that pins it, or saying "unpinned":
   - every business rule, limit (each max, cap, threshold, timeout and retry count), user-facing text, telemetry, audit or log record, wire contract, persisted data shape, configuration or environment variable, and trust boundary in the code being replaced;
   - every test suite in the repository and every CI pipeline the change will trigger, flagging any suite that no CI job runs;
   - the non-functional baseline: latency (p50 and p90), throughput, cost (for example tokens or queries per operation), resource use and error or fallback rates, measured on fixed scenarios.
3. **G2 Pin first, on the baseline:**
   - add pins for every unpinned row against the old code;
   - prove each pin with a mutant (`scripts/mutants.py`, one or more per row, in CI's environment), with zero survivors and zero errors;
   - error-path pins assert attempt or call counts, so an unscripted failure cannot satisfy them;
   - capture the baseline's outbound requests, side effects (stored records, emitted events and metrics) and run results for the fixed scenarios.
4. **G3 Like-for-like cutover:**
   - the pins stay unchanged, apart from envelope assertions the user approved;
   - re-apply the G2 mutants to the new code (cross-mutants) to prove the suite still detects every rule;
   - `scripts/test_surface.py` maps every removed or renamed test to its replacement or approved deletion, and no skip markers are added;
   - `scripts/request_diff.py` on outbound requests shows no differences, or only approved ones. Framework defaults such as streaming, retries, timeouts and versions change silently otherwise.
5. **G4 Framework-native audit, then adoption:**
   - **Audit.** After cutover, check every custom module, helper and setting the migration kept against the framework's installed source and its current official documentation. Record keep or replace for each, with evidence: the file and line in the installed package, the documentation URL and the version.
   - **Existing pins first.** Before mapping any later change, list the pins that already cover the area (search the inventory and the suite). A mapping that only looks at the new framework misses rules the old tests pin.
   - **Probe before adopting.** Before replacing hand-written logic with a framework primitive (a routing layer, ORM feature, retry or fallback policy, client class, error taxonomy, agent loop), probe it offline with fakes (a fake backend, a mock transport, the repository's own fixtures) for every pinned edge case. Produce a difference table; each difference is a Decision Ledger entry. Any business rule the framework does not enforce stays enforced in your code, with a pin. Probe safety and security classifiers under every provider or framework change.
6. **G5 Intentional changes:** one per commit. Flip the pin first (it must fail), then implement (it must pass).
7. **G6 Structural moves:** pure moves only, proven by the move and binding proofs (`references/proof-contracts.md`), tests included.
   - Python stacks use `scripts/ast_move_check.py` and `scripts/import_bindings.py`. Other stacks build the same contracts with their own parser, and prove the proofs first.
   - Record the layout rules in the plan.
   - Search non-code configuration (CI trigger paths, build files, container files, docs) for the moved paths.
   - Check package re-exports for import cycles before moving shared types.
8. **G7 Dead code:** run the reachability proof on the baseline and the candidate (`scripts/reachability.py` for Python; a language-native dead-code tool otherwise).
   - Dead on both trees means pre-existing; deleting it is a separate decision.
   - Dead only on the candidate means a caller was lost. Prove its behaviour moved before you delete it.
   - Delete tests of dead code. Re-target any pin that exercised a real rule through dead code to the production function.
9. **G8 Dependencies and configuration:**
   - declared dependencies equal direct imports (declare what you import, drop unused extras);
   - review the lockfile diff of shared and transitive libraries against their release notes;
   - keep versions unchanged unless the user approves otherwise, and run the dependency audit;
   - diff the configuration and deployment surface against the baseline: settings added, removed, renamed or re-defaulted, validation, CI variables, deployment scripts, infrastructure code, the example configuration, how leftover variables behave, and the deployment order.
10. **G9 Live comparison:**
    - run the end-to-end suite on the baseline and candidate builds, using the statistical protocol below;
    - `scripts/shape_diff.py` on side effects, plus a names-only check that every event, metric and field a dashboard, alert, report or downstream consumer queries is still produced;
    - when results differ, capture the inputs that reach external services on both sides (requests, payloads, schemas, parameters) and diff them before calling it noise.
11. **G10 Finish:**
    - every pipeline the change triggers passes in CI's environment;
    - suites no CI job runs have been run by hand and flagged;
    - data compatibility is proven (the candidate reads data the baseline wrote, or a reset is approved and announced);
    - the rollback is rehearsed outside production (baseline artefact plus baseline configuration on data the candidate wrote);
    - docs describe the result, and the merge request states breaking changes, data resets and the deployment order.

## Statistical Protocol

For nondeterministic systems (anything with models, networks, concurrency or time):
1. **Fix the plan before looking:** choose scenarios, repeats (at least 3 per scenario per build; 5 or more for a close call) and thresholds for quality, latency (p50 and p90) and cost.
2. **Run both builds** in the same conditions, without other load.
3. **Judge with `scripts/rate_compare.py`:** a one-sided Fisher test overall and per scenario, with a Bonferroni correction that counts every scenario you looked at.
4. **Report rates with sample sizes,** and never move a threshold after seeing the results.

## Proof Toolkit

The scripts live in this skill's `scripts/` folder and use only the standard library. The two general verification scripts, `snapshot.sh` and `ci_in_image.sh`, belong to the parent `plan-mode` skill. Run them with any Python 3.10+. Run `import_bindings.py dump` with the project's own interpreter, so project imports resolve.

| Script | Proves | Stack |
| --- | --- | --- |
| `plan-mode/scripts/snapshot.sh <repo> <path>...` | Records the working tree as a commit object without touching HEAD, the index or the files. Verify uncommitted work against this. | any |
| `plan-mode/scripts/ci_in_image.sh <repo> <commit> <image> <command>` | Runs a CI job's command inside CI's image, on exactly that commit. | any |
| `mutants.py --tree <copy> --spec mutants.json [--package P] -- <test command>` | That each pin detects its rule. It refuses git work trees and requires a green unmutated run first; with `--package`, it checks that Python tests import the copy. | any |
| `test_surface.py <repo> <base> <head> --map <file>` | That no test was removed, renamed or skipped without a map entry. Built-in patterns cover Python, JS/TS, PHP, Go, Java/Kotlin, C#, Ruby and Rust; extend them with `--pattern`. | any |
| `request_diff.py <baseline_dir> <candidate_dir> [--group KEY]` | That captured outbound requests keep every parameter, grouped by endpoint, model or operation. | any |
| `shape_diff.py <baseline> <candidate> [--group KEY] [--names-only KEY]` | That stored records, events and metrics keep their fields, types and names. | any |
| `rate_compare.py <baseline.jsonl> <candidate.jsonl>` | That pass rate, latency and cost stay within thresholds fixed in advance. | any |
| `ast_move_check.py`, `import_bindings.py`, `reachability.py` | The move, binding and reachability proofs, implemented for Python. | Python reference |

## Plan Bookkeeping

Keep the plan under `.git/agent-plans/` (see `plan-mode`). It holds:
- the commit list, with each commit's status and SHA;
- a decisions table (date, option chosen, evidence);
- the architecture and layout rules;
- the inventory and test map;
- the baseline captures and non-functional numbers;
- the proof-fixture results;
- open investigations, with their results.

Update it as soon as anything changes; the next agent starts from it.

## References

- `references/proof-contracts.md`: the language-neutral contract for every proof, how to prove the proofs, and per-language parser and tool options.
- `references/migration-types.md`: extra inventory rows and proofs for each migration type.
- `references/implementer-prompt.md`: the implementer prompt template and the fail-first pattern for intentional changes.
- `references/failure-modes.md`: the failure modes each gate prevents, as a planning and review checklist.
