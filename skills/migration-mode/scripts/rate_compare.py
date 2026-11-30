"""Decide whether a candidate is worse than its baseline in quality, latency or cost, using thresholds set in advance.

Usage: python3 rate_compare.py <baseline.jsonl> <candidate.jsonl> [--alpha 0.05] [--scenarios-compared K]
                               [--max-p50-regression 0.10] [--max-p90-regression 0.10] [--metric NAME=MAX_REGRESSION]...

Each line is one run of one scenario: {"scenario": "S01", "passed": true, "duration_s": 12.3, ...numeric metrics}.
Run every scenario several times on both builds (at least 3; 5 or more before deciding a close call), because
LLM-backed, networked, concurrent and time-dependent systems vary between runs.

Fix the thresholds before looking at results, then run this; do not move them afterwards.
  - Quality: a one-sided Fisher exact test (is the candidate's pass rate lower?) overall at --alpha, and per scenario at
    --alpha / K (Bonferroni), where K defaults to the number of scenarios compared. Raise K with --scenarios-compared when
    you picked these scenarios out of a larger set, so the worst-looking one is not mistaken for a regression.
  - Latency: candidate p50 and p90 must not exceed baseline by more than the given fractions (negative disables a check).
  - Metrics: --metric tokens=0.10 fails if the candidate's mean exceeds the baseline's by more than 10%.
Exit status 1 when any check fails. Scenarios with fewer than 3 runs on a side are reported as underpowered.
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import pathlib
import statistics
import sys


def _records(path: pathlib.Path) -> list[dict[str, object]]:
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".json":
        rows = json.loads(text)
    else:
        rows = [json.loads(line) for line in text.splitlines() if line.strip()]
    for row in rows:
        if not isinstance(row, dict) or "scenario" not in row or "passed" not in row:
            raise SystemExit(f"{path}: every record needs 'scenario' and 'passed'")
    return rows


def fisher_less(base_pass: int, base_fail: int, cand_pass: int, cand_fail: int) -> float:
    """P(candidate passes <= observed) under the hypergeometric null: small means the candidate is likely worse."""
    total_pass = base_pass + cand_pass
    total = base_pass + base_fail + cand_pass + cand_fail
    cand_n = cand_pass + cand_fail
    denominator = math.comb(total, cand_n)
    low = max(0, cand_n - (total - total_pass))
    return sum(math.comb(total_pass, x) * math.comb(total - total_pass, cand_n - x) for x in range(low, cand_pass + 1)) / denominator


def _number(row: dict[str, object], key: str) -> float | None:
    value = row.get(key)
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _quantile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(q * (len(ordered) - 1) + 0.5))]


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("baseline", type=pathlib.Path)
    parser.add_argument("candidate", type=pathlib.Path)
    parser.add_argument("--alpha", type=float, default=0.05)
    parser.add_argument("--scenarios-compared", type=int)
    parser.add_argument("--max-p50-regression", type=float, default=0.10)
    parser.add_argument("--max-p90-regression", type=float, default=0.10)
    parser.add_argument("--metric", action="append", default=[])
    args = parser.parse_args()
    base, cand = _records(args.baseline), _records(args.candidate)
    failures: list[str] = []

    def tally(rows: list[dict[str, object]]) -> dict[str, list[int]]:
        counts: dict[str, list[int]] = collections.defaultdict(lambda: [0, 0])
        for row in rows:
            counts[str(row["scenario"])][0 if row["passed"] else 1] += 1
        return counts

    base_counts, cand_counts = tally(base), tally(cand)
    shared = sorted(set(base_counts) & set(cand_counts))
    k = args.scenarios_compared or max(1, len(shared))
    bp, bf = sum(v[0] for v in base_counts.values()), sum(v[1] for v in base_counts.values())
    cp, cf = sum(v[0] for v in cand_counts.values()), sum(v[1] for v in cand_counts.values())
    overall_p = fisher_less(bp, bf, cp, cf)
    print(f"overall pass: baseline {bp}/{bp + bf} | candidate {cp}/{cp + cf} | one-sided p={overall_p:.4f} (alpha {args.alpha})")
    if overall_p < args.alpha:
        failures.append(f"overall pass rate is lower (p={overall_p:.4f})")
    for scenario in shared:
        (sp, sf), (tp, tf) = base_counts[scenario], cand_counts[scenario]
        p = fisher_less(sp, sf, tp, tf)
        notes = []
        if min(sp + sf, tp + tf) < 3:
            notes.append("underpowered")
        if p < args.alpha / k:
            notes.append("WORSE")
            failures.append(f"scenario {scenario} is worse (p={p:.4f} < {args.alpha / k:.4f})")
        print(f"  {scenario}: {sp}/{sp + sf} -> {tp}/{tp + tf} p={p:.4f} {' '.join(notes)}")
    for scenario in sorted(set(base_counts) ^ set(cand_counts)):
        print(f"  {scenario}: only on one side (not compared)")

    base_d = [v for r in base if (v := _number(r, "duration_s")) is not None]
    cand_d = [v for r in cand if (v := _number(r, "duration_s")) is not None]
    if base_d and cand_d:
        for label, q, limit in (("p50", 0.5, args.max_p50_regression), ("p90", 0.9, args.max_p90_regression)):
            before, after = _quantile(base_d, q), _quantile(cand_d, q)
            change = (after - before) / before if before else 0.0
            print(f"latency {label}: {before:.2f}s -> {after:.2f}s ({change:+.0%}, limit {'off' if limit < 0 else f'+{limit:.0%}'})")
            if limit >= 0 and change > limit:
                failures.append(f"latency {label} regressed by {change:.0%}")
    for item in args.metric:
        name, _, limit_text = item.partition("=")
        limit = float(limit_text)
        before_values = [v for r in base if (v := _number(r, name)) is not None]
        after_values = [v for r in cand if (v := _number(r, name)) is not None]
        if not before_values or not after_values:
            failures.append(f"metric {name} is missing on one side"); continue
        before, after = statistics.mean(before_values), statistics.mean(after_values)
        change = (after - before) / before if before else 0.0
        print(f"metric {name}: mean {before:.2f} -> {after:.2f} ({change:+.0%}, limit +{limit:.0%})")
        if change > limit:
            failures.append(f"metric {name} regressed by {change:.0%}")

    for failure in failures:
        print(f"FAIL: {failure}")
    if not failures:
        print("OK: no regression beyond the thresholds")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
