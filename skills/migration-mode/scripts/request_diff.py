"""Prove outbound calls did not change shape: diff every parameter of captured requests from two builds.

Usage: python3 request_diff.py <baseline_dir> <candidate_dir> [--group KEYPATH]... [--content KEY]...

Each *.json file in a directory holds one captured outbound request body (a JSON object): an HTTP API call, a queue
message, an RPC payload. Capture the same scenarios on the baseline and candidate builds, for example with an HTTP
client hook or a recording proxy, then compare.

Requests are grouped by the values at each --group key path (dot paths; numeric parts index lists, for example
tools.0.name or model). Without --group, everything is one group. Within each group, every top-level parameter is
compared as the set of values seen, except --content keys, whose values legitimately vary between runs (defaults:
input, messages, prompt, contents). Differences in streaming flags, retries, timeouts, model or version selection,
tool choice or any default the framework sends silently are exactly what this catches.

Exit status 1 if a group exists on one side only, or if any parameter differs.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

DEFAULT_CONTENT_KEYS: tuple[str, ...] = ("input", "messages", "prompt", "contents")


def _at(document: object, keypath: str) -> object:
    current = document
    for part in keypath.split("."):
        if isinstance(current, list) and part.isdigit() and int(part) < len(current):
            current = current[int(part)]
        elif isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return None
    return current


def _load(directory: pathlib.Path) -> list[dict[str, object]]:
    documents = []
    for path in sorted(directory.glob("*.json")):
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            raise SystemExit(f"{path} is not valid JSON")
        if isinstance(value, dict):
            documents.append(value)
    if not documents:
        raise SystemExit(f"{directory} holds no JSON object captures")
    return documents


def _canonical(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def _groups(documents: list[dict[str, object]], keypaths: list[str], content: set[str]) -> dict[str, dict[str, set[str]]]:
    groups: dict[str, dict[str, set[str]]] = {}
    for document in documents:
        label = " | ".join(f"{keypath}={_canonical(_at(document, keypath))}" for keypath in keypaths) or "all"
        params = groups.setdefault(label, {})
        for key, value in document.items():
            if key not in content:
                params.setdefault(key, set()).add(_canonical(value))
    return groups


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("baseline", type=pathlib.Path)
    parser.add_argument("candidate", type=pathlib.Path)
    parser.add_argument("--group", action="append", default=[])
    parser.add_argument("--content", action="append", default=None, help="parameter whose value is content, not shape")
    args = parser.parse_args()
    content: set[str] = set(args.content if args.content is not None else DEFAULT_CONTENT_KEYS)

    baseline = _groups(_load(args.baseline), args.group, content)
    candidate = _groups(_load(args.candidate), args.group, content)
    differences = 0
    for label in sorted(set(baseline) | set(candidate)):
        if label not in candidate:
            print(f"group only in baseline: {label}"); differences += 1; continue
        if label not in baseline:
            print(f"group only in candidate: {label}"); differences += 1; continue
        old, new = baseline[label], candidate[label]
        for key in sorted(set(old) | set(new)):
            if key not in new:
                print(f"[{label}] parameter only in baseline: {key} = {sorted(old[key])[0][:120]}"); differences += 1
            elif key not in old:
                print(f"[{label}] parameter only in candidate: {key} = {sorted(new[key])[0][:120]}"); differences += 1
            elif old[key] != new[key]:
                print(f"[{label}] parameter differs: {key}: {sorted(old[key])[0][:80]} -> {sorted(new[key])[0][:80]}"); differences += 1
    print(f"groups compared: {len(set(baseline) & set(candidate))} | differences: {differences}")
    return 1 if differences else 0


if __name__ == "__main__":
    sys.exit(main())
