"""Prove no test was silently lost: compare the test surface of two commits, in any language.

Usage: python3 test_surface.py <repo> <base> <head> [--path P]... [--map FILE]... [--pattern EXT=REGEX]...
                               [--skip-pattern EXT=REGEX]...

Collects test names at <base> and <head> from files under each --path (default: the whole repository), using built-in
patterns per file extension. Python, JavaScript/TypeScript, PHP, Go, Java/Kotlin, C#, Ruby and Rust are built in.
--pattern adds or overrides a test-name regex for an extension (group 1 or the last group is the name);
--skip-pattern does the same for skip/ignore markers.

Fails (exit 1) when:
  - a test name disappeared (or occurs fewer times) and is not named in any --map file. A test map, for example a
    Markdown table of "old test -> replacing test or approved deletion", is required whenever tests are removed;
  - the number of skip/ignore/xfail markers grew.
Names are compared by count, so moving a test between files is not a removal; renaming one is, and must be mapped.
"""

from __future__ import annotations

import argparse
import collections
import re
import subprocess
import sys

TEST_PATTERNS: dict[str, list[str]] = {
    ".py": [r"^\s*(?:async\s+)?def (test_\w+)\s*\("],
    ".js": [r"\b(?:it|test)(?:\.(?:only|concurrent|failing))?(?:\.each\([^)]*\))?\(\s*(['\"`])(.+?)\1"],
    ".php": [r"function\s+(test\w+)\s*\(", r"(?:@test|#\[Test\])\s+(?:(?:public|protected|private|static)\s+)*function\s+(\w+)\s*\("],
    ".go": [r"^func\s+(Test\w+)\s*\("],
    ".java": [r"@Test\b[^;{]*?\s(?:void|fun)\s+(\w+)\s*\("],
    ".cs": [r"\[(?:Fact|Theory|Test|TestMethod|TestCase)[^\]]*\]\s*(?:\[[^\]]*\]\s*)*(?:public\s+)?(?:async\s+)?(?:Task|void)\s+(\w+)\s*\("],
    ".rb": [r"^\s*(?:it|test|specify)\s+(['\"])(.+?)\1", r"^\s*def\s+(test_\w+)"],
    ".rs": [r"#\[(?:tokio::)?test[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)"],
}
SKIP_PATTERNS: dict[str, list[str]] = {
    ".py": [r"pytest\.mark\.(?:skip|skipif|xfail)\b", r"pytest\.(?:skip|xfail)\(", r"unittest\.skip"],
    ".js": [r"\b(?:it|test|describe)\.(?:skip|todo)\b", r"\bx(?:it|test|describe)\("],
    ".php": [r"markTestSkipped|markTestIncomplete", r"#\[(?:Group\(['\"]skip|RequiresPhp)"],
    ".go": [r"\bt\.Skip(?:f|Now)?\("],
    ".java": [r"@(?:Disabled|Ignore)\b"],
    ".cs": [r"\bSkip\s*=", r"\[Ignore"],
    ".rb": [r"^\s*(?:skip|pending|xit|xspecify)\b"],
    ".rs": [r"#\[ignore\b"],
}
ALIASES = {".jsx": ".js", ".ts": ".js", ".tsx": ".js", ".mjs": ".js", ".cjs": ".js", ".kt": ".java", ".kts": ".java"}


def _git(repo: str, *args: str) -> str:
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, check=True).stdout


def _family(path: str) -> str | None:
    for extension in sorted(set(TEST_PATTERNS) | set(ALIASES), key=len, reverse=True):
        if path.endswith(extension):
            return ALIASES.get(extension, extension)
    return None


def _surface(repo: str, rev: str, paths: list[str], tests: dict[str, list[re.Pattern[str]]], skips: dict[str, list[re.Pattern[str]]]):
    names: collections.Counter[str] = collections.Counter()
    where: dict[str, str] = {}
    skip_count = 0
    for path in _git(repo, "ls-tree", "-r", "--name-only", rev, "--", *paths).splitlines():
        family = _family(path)
        if family is None:
            continue
        source = _git(repo, "show", f"{rev}:{path}")
        for pattern in tests.get(family, []):
            for match in pattern.finditer(source):
                name = match.group(match.lastindex or 0)
                names[name] += 1
                where.setdefault(name, path)
        for pattern in skips.get(family, []):
            skip_count += len(pattern.findall(source))
    return names, where, skip_count


def _overrides(values: list[str], base: dict[str, list[str]]) -> dict[str, list[re.Pattern[str]]]:
    merged = {key: list(value) for key, value in base.items()}
    for item in values:
        extension, _, regex = item.partition("=")
        if not extension.startswith(".") or not regex:
            raise SystemExit(f"invalid pattern {item!r}: use .ext=REGEX")
        merged[ALIASES.get(extension, extension)] = [regex]
    return {key: [re.compile(regex, re.M) for regex in value] for key, value in merged.items()}


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("repo")
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--path", action="append", default=[])
    parser.add_argument("--map", action="append", default=[], help="text file(s) that name each removed test and what replaced it")
    parser.add_argument("--pattern", action="append", default=[])
    parser.add_argument("--skip-pattern", action="append", default=[])
    args = parser.parse_args()
    paths = args.path or ["."]
    tests = _overrides(args.pattern, TEST_PATTERNS)
    skips = _overrides(args.skip_pattern, SKIP_PATTERNS)

    base, base_where, base_skips = _surface(args.repo, args.base, paths, tests, skips)
    head, _, head_skips = _surface(args.repo, args.head, paths, tests, skips)
    removed = base - head
    added = head - base
    mapping = "\n".join(open(path, encoding="utf-8", errors="replace").read() for path in args.map)
    unmapped = sorted(name for name in removed if name not in mapping)

    print(f"tests: base {sum(base.values())} -> head {sum(head.values())} | removed {sum(removed.values())} | added {sum(added.values())}")
    print(f"skip/ignore/xfail markers: base {base_skips} -> head {head_skips}")
    for name in sorted(removed):
        status = "mapped" if name not in unmapped else "UNMAPPED"
        print(f"  removed [{status}] {name}  ({base_where.get(name, '?')})")

    failed = False
    if removed and not args.map:
        print("FAIL: tests were removed but no --map was given; map every removed test to its replacement or approved deletion")
        failed = True
    elif unmapped:
        print(f"FAIL: {len(unmapped)} removed test(s) are not named in the test map")
        failed = True
    if head_skips > base_skips:
        print(f"FAIL: skip/ignore/xfail markers grew by {head_skips - base_skips}")
        failed = True
    if not failed:
        print("OK: every removed test is mapped and no skips were added")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
