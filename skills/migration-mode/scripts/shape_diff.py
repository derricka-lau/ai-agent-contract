"""Prove side effects kept their shape: compare persisted documents, events or log records from two builds.

Usage: python3 shape_diff.py <baseline> <candidate> [--group KEYPATH] [--names-only KEYPATH]

<baseline> and <candidate> are each a directory of .json/.jsonl files or a single such file. Every JSON object is one
record: a stored document or row export, a telemetry or analytics event, a structured log line, a message published to a
queue. Capture the same scenarios on both builds.

The shape of a record is its set of field paths with JSON types (for example customer.id:str, items[]:object).
Records are grouped by the value at --group (for example an event name or a document type); a group's shape is the
union over its records. The report lists, per group, fields that disappeared, fields that appeared and type changes,
plus groups that exist on one side only. Dashboards, alerts, reports and downstream consumers break on exactly these.

--names-only KEYPATH compares only the set of values at KEYPATH (for example metric or event names), which is the quick
check that every name a dashboard or alert queries is still emitted.

Exit status 1 on any difference.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys


def _records(source: pathlib.Path) -> list[dict[str, object]]:
    files = sorted(p for p in source.rglob("*") if p.suffix in (".json", ".jsonl")) if source.is_dir() else [source]
    records: list[dict[str, object]] = []
    for path in files:
        text = path.read_text(encoding="utf-8")
        chunks = text.splitlines() if path.suffix == ".jsonl" else [text]
        for number, chunk in enumerate(chunks, start=1):
            if not chunk.strip():
                continue
            try:
                value = json.loads(chunk)
            except ValueError:
                raise SystemExit(f"{path}:{number} is not valid JSON")
            items = value if isinstance(value, list) else [value]
            records.extend(item for item in items if isinstance(item, dict))
    if not records:
        raise SystemExit(f"{source} holds no JSON object records")
    return records


def _type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "bool"
    if isinstance(value, (int, float)):
        return "number"
    return {str: "str", list: "array", dict: "object"}.get(type(value), type(value).__name__)


def _paths(value: object, prefix: str, out: set[str]) -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            path = f"{prefix}.{key}" if prefix else key
            out.add(f"{path}:{_type(child)}")
            _paths(child, path, out)
    elif isinstance(value, list):
        for child in value:
            out.add(f"{prefix}[]:{_type(child)}")
            _paths(child, f"{prefix}[]", out)


def _at(record: object, keypath: str) -> object:
    current = record
    for part in keypath.split("."):
        current = current.get(part) if isinstance(current, dict) else None
    return current


def _shapes(records: list[dict[str, object]], group: str | None) -> dict[str, set[str]]:
    shapes: dict[str, set[str]] = {}
    for record in records:
        label = json.dumps(_at(record, group)) if group else "all"
        _paths(record, "", shapes.setdefault(label, set()))
    return shapes


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("baseline", type=pathlib.Path)
    parser.add_argument("candidate", type=pathlib.Path)
    parser.add_argument("--group")
    parser.add_argument("--names-only")
    args = parser.parse_args()
    old_records, new_records = _records(args.baseline), _records(args.candidate)

    if args.names_only:
        old_names = {json.dumps(_at(r, args.names_only)) for r in old_records}
        new_names = {json.dumps(_at(r, args.names_only)) for r in new_records}
        for name in sorted(old_names - new_names):
            print(f"name no longer emitted: {name}")
        for name in sorted(new_names - old_names):
            print(f"new name emitted: {name}")
        print(f"names compared: {len(old_names | new_names)} | differences: {len(old_names ^ new_names)}")
        return 1 if old_names ^ new_names else 0

    old, new = _shapes(old_records, args.group), _shapes(new_records, args.group)
    differences = 0
    for label in sorted(set(old) | set(new)):
        if label not in new:
            print(f"group only in baseline: {label}"); differences += 1; continue
        if label not in old:
            print(f"group only in candidate: {label}"); differences += 1; continue
        lost, gained = old[label] - new[label], new[label] - old[label]
        lost_fields = {p.rsplit(":", 1)[0] for p in lost}
        gained_fields = {p.rsplit(":", 1)[0] for p in gained}
        for field in sorted(lost_fields & gained_fields):
            before = sorted(p.rsplit(":", 1)[1] for p in lost if p.rsplit(":", 1)[0] == field)
            after = sorted(p.rsplit(":", 1)[1] for p in gained if p.rsplit(":", 1)[0] == field)
            print(f"[{label}] type changed: {field}: {'/'.join(before)} -> {'/'.join(after)}"); differences += 1
        for field in sorted(lost_fields - gained_fields):
            print(f"[{label}] field disappeared: {field}"); differences += 1
        for field in sorted(gained_fields - lost_fields):
            print(f"[{label}] field appeared: {field}"); differences += 1
    print(f"groups compared: {len(set(old) & set(new))} | differences: {differences}")
    return 1 if differences else 0


if __name__ == "__main__":
    sys.exit(main())
