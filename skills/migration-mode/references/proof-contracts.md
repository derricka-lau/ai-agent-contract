# Proof Contracts

Every proof in migration-mode is defined by a language-neutral contract: what it must show, and what it must catch. The bundled scripts implement some contracts directly for any stack; the structural proofs (moves, bindings, reachability) need a real parser, so for languages other than Python you build them with that language's own parser or compiler, against the same contract.

## Prove The Proof (Applies To Every Proof)

A proof that never fails proves nothing. Before trusting any proof tool, bundled or written for a stack, run it on:

- **a known-good fixture**, which must pass; and
- **a known-bad fixture for each failure it claims to catch**, which must fail.

Keep both fixtures next to the tool and rerun them whenever the tool changes. Record the fixture results in the plan.

## Structural Proofs (Need A Parser)

Text matching is unsound for these: reordering two statements inside a function looks like a move to a line-based diff.

### Move Proof

- **Contract:** across all files changed by the commit, after removing import, use, require, package and namespace declarations, the multiset of top-level definitions (each compared as its full syntax tree) is identical between base and head. Definitions may move between files; nothing inside them may change.
- **Must catch:** a changed statement, a reordered statement inside a definition, a changed default value, a dropped decorator, annotation or attribute.
- **Known-bad fixtures:** edit one statement; swap two statements in one function; change a default argument.
- **Python:** `scripts/ast_move_check.py`.
- **Other languages:** parse with the language's parser, drop import nodes, serialise each top-level declaration's syntax tree without positions, and compare multisets. Candidate parsers: the TypeScript compiler API for TypeScript and JavaScript; `go/parser` with `go/ast`; the javac compiler tree API or JavaParser for Java; the Kotlin compiler's PSI; Roslyn for C#; `nikic/php-parser` for PHP; Prism for Ruby; `syn` for Rust; SwiftSyntax for Swift. tree-sitter covers many languages at once but is syntax-only and adds a dependency.

### Binding Proof

- **Contract:** every name an import or reference statement binds resolves to the same definition (same source text, or same value for constants) before and after, through the rename map of moved files. Tests are included.
- **Must catch:** an import re-pointed at a different object with the same name; a constant now read from a different module with a different value.
- **Known-bad fixture:** two modules defining `f` differently; switch an import from one to the other.
- **Python:** `scripts/import_bindings.py` (runtime fingerprints).
- **Other languages:** use the compiler's symbol resolution: the TypeScript type checker (symbol at location, then its declaration); `go/types` (`Info.Uses`); Roslyn's semantic model; javac element and tree utilities or JavaParser's symbol solver; PHPStan reflection for PHP; for dynamic languages without static resolution (Ruby, JavaScript without types), fingerprint at runtime as the Python script does: load the application and hash each bound object's source.

### Reachability Proof

- **Contract:** list the definitions unreachable from the real entry points (routes, handlers, jobs, CLI commands, framework-registered hooks, module-level code) on the baseline and on the candidate, and classify each as dead on both (pre-existing), dead only on the candidate (a lost caller) or dead only on the baseline.
- **Must catch:** a function whose only caller was removed by the migration.
- **Known-bad fixture:** remove the only call to a helper; the helper must appear as dead only on the candidate.
- **Python:** `scripts/reachability.py` (conservative: names and attributes count as references).
- **Other languages:** a dead-code tool run on both trees and compared, for example knip for JavaScript and TypeScript, `deadcode` from golang.org/x/tools for Go, PHPStan or Psalm unused-code checks for PHP, Roslyn analyzers for C#, the compiler's dead-code lint for Rust, debride for Ruby. Verify each tool's current status before use, and add framework entry points (reflection, dependency injection, routing by string) to its configuration so live code is not reported dead.

## Behavioural Proofs (Any Stack, Bundled)

| Contract | Script | Must catch | Known-bad fixture |
| --- | --- | --- | --- |
| Each pinned rule has a test that fails when the rule changes | `mutants.py` | a rule with no pin (the mutant survives) | a mutant of an unpinned value |
| No test silently disappears or gets skipped | `test_surface.py` | a removed or renamed test with no map entry; added skip markers | delete one test; add one skip |
| Outbound calls keep every parameter | `request_diff.py` | a changed default (streaming, retries, timeout, version, tool choice) | flip one parameter in one capture |
| Side effects keep their shape and names | `shape_diff.py` | a disappeared or retyped field; an event or metric no longer emitted | drop one field from one record |
| Quality, latency and cost do not regress beyond fixed thresholds | `rate_compare.py` | a lower pass rate; a p50 or p90 increase beyond the limit | a candidate with clearly fewer passes |
| Uncommitted work equals what was verified | `plan-mode/scripts/snapshot.sh` | a commit whose tree differs from the verified snapshot | commit an extra change |
| CI passes in CI's own environment | `plan-mode/scripts/ci_in_image.sh` | a pass that depends on local tools | run against an image missing a tool |

The test suite for this skill runs every bundled script against both kinds of fixture.
