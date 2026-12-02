const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const scripts = path.join(root, 'skills', 'migration-mode', 'scripts');
const planScripts = path.join(root, 'skills', 'plan-mode', 'scripts');
const python = spawnSync('python3', ['--version']).status === 0 ? 'python3' : null;
const skipWithoutPython = python ? false : 'python3 is not available';

function run(command, args, cwd, env = process.env) {
  return spawnSync(command, args, { cwd, env, encoding: 'utf8' });
}

function withoutGitIdentity() {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'user.useConfigOnly',
    GIT_CONFIG_VALUE_0: 'true',
  };
  for (const name of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) {
    delete env[name];
  }
  return env;
}

function tempDir(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-scripts-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function write(base, relative, content) {
  const target = path.join(base, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

const noHooks = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-scripts-no-hooks-'));
process.on('exit', () => fs.rmSync(noHooks, { recursive: true, force: true }));

function git(cwd, ...args) {
  const result = run('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', `core.hooksPath=${noHooks}`, ...args], cwd);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test('every proof script is syntactically valid', { skip: skipWithoutPython }, () => {
  for (const file of fs.readdirSync(scripts)) {
    const target = path.join(scripts, file);
    const result = file.endsWith('.py')
      ? run(python, ['-c', 'import ast, sys; ast.parse(open(sys.argv[1]).read())', target], root)
      : run('bash', ['-n', target], root);
    assert.equal(result.status, 0, `${file}: ${result.stderr}`);
  }
});

test('ast_move_check accepts a pure move and rejects a logic change', { skip: skipWithoutPython }, (t) => {
  const repo = tempDir(t);
  git(repo, 'init', '-q');
  write(repo, 'pkg/a.py', 'def f():\n    return 1\n');
  write(repo, 'pkg/use.py', 'from .a import f\n\n\ndef g():\n    return f()\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');

  fs.renameSync(path.join(repo, 'pkg/a.py'), path.join(repo, 'pkg/b.py'));
  write(repo, 'pkg/use.py', 'from .b import f\n\n\ndef g():\n    return f()\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'move');
  const moved = run(python, [path.join(scripts, 'ast_move_check.py'), repo, base, 'HEAD'], repo);
  assert.equal(moved.status, 0, moved.stdout);
  assert.match(moved.stdout, /CODE IDENTICAL/);

  write(repo, 'pkg/b.py', 'def f():\n    return 2\n');
  git(repo, 'commit', '-q', '-am', 'change');
  const changed = run(python, [path.join(scripts, 'ast_move_check.py'), repo, base, 'HEAD'], repo);
  assert.equal(changed.status, 1, changed.stdout);
  assert.match(changed.stdout, /CODE DIFFERS/);
  assert.match(changed.stdout, /only in head: f/);
});

test('import_bindings detects an import that now binds a different object', { skip: skipWithoutPython }, (t) => {
  const base = tempDir(t);
  const trees = {
    old: { 'pkg/__init__.py': '', 'pkg/a.py': 'def f():\n    return 1\n', 'pkg/use.py': 'from pkg.a import f\n' },
    same: { 'pkg/__init__.py': '', 'pkg/b.py': 'def f():\n    return 1\n', 'pkg/use.py': 'from pkg.b import f\n' },
    other: { 'pkg/__init__.py': '', 'pkg/b.py': 'def f():\n    return 2\n', 'pkg/use.py': 'from pkg.b import f\n' },
  };
  for (const [name, files] of Object.entries(trees)) {
    for (const [relative, content] of Object.entries(files)) {
      write(path.join(base, name), relative, content);
    }
    const dumped = run(python, [path.join(scripts, 'import_bindings.py'), 'dump', path.join(base, name), path.join(base, `${name}.json`), '--package', 'pkg'], base);
    assert.equal(dumped.status, 0, dumped.stdout + dumped.stderr);
  }
  const same = run(python, [path.join(scripts, 'import_bindings.py'), 'compare', path.join(base, 'old.json'), path.join(base, 'same.json')], base);
  assert.equal(same.status, 0, same.stdout);
  assert.match(same.stdout, /different objects: 0/);

  const other = run(python, [path.join(scripts, 'import_bindings.py'), 'compare', path.join(base, 'old.json'), path.join(base, 'other.json')], base);
  assert.equal(other.status, 1, other.stdout);
  assert.match(other.stdout, /DIFFERENT pkg\.use: 'f'/);
});

test('reachability reports dead code and code that became dead only on the candidate', { skip: skipWithoutPython }, (t) => {
  const base = tempDir(t);
  write(path.join(base, 'baseline'), 'pkg/m.py', 'def main():\n    used()\n    helper()\n\n\ndef used():\n    return 1\n\n\ndef helper():\n    return 2\n\n\ndef unused():\n    return 3\n');
  write(path.join(base, 'candidate'), 'pkg/m.py', 'def main():\n    used()\n\n\ndef used():\n    return 1\n\n\ndef helper():\n    return 2\n\n\ndef unused():\n    return 3\n');

  const single = run(python, [path.join(scripts, 'reachability.py'), path.join(base, 'candidate'), '--package', 'pkg'], base);
  assert.equal(single.status, 0, single.stderr);
  assert.match(single.stdout, /\tunused/);
  assert.match(single.stdout, /\thelper/);
  assert.doesNotMatch(single.stdout, /\tused\b/);

  const compared = run(python, [path.join(scripts, 'reachability.py'), path.join(base, 'candidate'), '--package', 'pkg', '--baseline', path.join(base, 'baseline')], base);
  assert.equal(compared.status, 0, compared.stderr);
  const [candidateOnly, both] = compared.stdout.split(/^dead on both/m);
  assert.match(candidateOnly, /\thelper/);
  assert.match(both, /\tunused/);
});

test('mutants kills pinned rules, reports unpinned ones, and refuses git work trees', { skip: skipWithoutPython }, (t) => {
  const tree = tempDir(t);
  write(tree, 'pkg/__init__.py', '');
  write(tree, 'pkg/rules.py', 'LIMIT = 4\nLABEL = "visible"\n');
  write(tree, 'check.py', 'import sys\nsys.path.insert(0, ".")\nfrom pkg.rules import LIMIT\nassert LIMIT == 4\n');
  write(tree, 'spec.json', JSON.stringify([
    { id: 'limit-off-by-one', file: 'pkg/rules.py', old: 'LIMIT = 4', new: 'LIMIT = 5' },
    { id: 'label-changed', file: 'pkg/rules.py', old: '"visible"', new: '"hidden"' },
    { id: 'missing-anchor', file: 'pkg/rules.py', old: 'NOT PRESENT', new: 'x' },
  ]));
  const result = run(python, [path.join(scripts, 'mutants.py'), '--tree', tree, '--spec', path.join(tree, 'spec.json'), '--package', 'pkg', '--', python, 'check.py'], tree);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /KILLED\s+limit-off-by-one/);
  assert.match(result.stdout, /SURVIVED\s+label-changed/);
  assert.match(result.stdout, /ERROR\s+missing-anchor/);
  assert.equal(fs.readFileSync(path.join(tree, 'pkg/rules.py'), 'utf8'), 'LIMIT = 4\nLABEL = "visible"\n');
  assert.equal(fs.readdirSync(tree, { recursive: true }).some((entry) => String(entry).includes('__pycache__')), false);

  fs.mkdirSync(path.join(tree, '.git'));
  const refused = run(python, [path.join(scripts, 'mutants.py'), '--tree', tree, '--spec', path.join(tree, 'spec.json'), '--package', 'pkg', '--', python, 'check.py'], tree);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /contains \.git/);
});

test('snapshot records the working tree without moving HEAD, the index, files or needing a git identity', (t) => {
  const repo = tempDir(t);
  git(repo, 'init', '-q');
  write(repo, 'file.txt', 'committed\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const head = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'file.txt', 'working tree\n');

  const result = run('bash', [path.join(planScripts, 'snapshot.sh'), repo, 'file.txt'], repo, withoutGitIdentity());
  assert.equal(result.status, 0, result.stderr);
  const snapshot = result.stdout.trim();
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
  assert.equal(git(repo, 'diff', '--cached', '--name-only'), '');
  assert.equal(fs.readFileSync(path.join(repo, 'file.txt'), 'utf8'), 'working tree\n');
  assert.equal(git(repo, 'show', `${snapshot}:file.txt`), 'working tree');
  assert.equal(git(repo, 'rev-parse', `${snapshot}^`), head);
});

test('mutants works for a non-Python stack when no package is given', { skip: skipWithoutPython }, (t) => {
  const tree = tempDir(t);
  write(tree, 'rules.js', 'module.exports = { LIMIT: 4 };\n');
  write(tree, 'check.js', "const assert = require('node:assert');\nassert.equal(require('./rules').LIMIT, 4);\n");
  write(tree, 'spec.json', JSON.stringify([{ id: 'limit-off-by-one', file: 'rules.js', old: 'LIMIT: 4', new: 'LIMIT: 5' }]));
  const result = run(python, [path.join(scripts, 'mutants.py'), '--tree', tree, '--spec', path.join(tree, 'spec.json'), '--', process.execPath, 'check.js'], tree);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /KILLED\s+limit-off-by-one/);
});

test('test_surface catches unmapped removals and new skips across languages, and passes a mapped change', { skip: skipWithoutPython }, (t) => {
  const repo = tempDir(t);
  git(repo, 'init', '-q');
  write(repo, 'tests/test_rules.py', 'def test_limit():\n    pass\n\n\ndef test_label():\n    pass\n');
  write(repo, 'web/rules.spec.ts', "it('renders the card', () => {});\nit('keeps focus', () => {});\n");
  write(repo, 'svc/rules_test.go', 'package svc\n\nfunc TestRetry(t *testing.T) {}\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'tests/test_rules.py', 'def test_limit():\n    pass\n');
  write(repo, 'web/rules.spec.ts', "it('renders the card', () => {});\nit.skip('keeps focus after refresh', () => {});\n");
  write(repo, 'svc/rules_test.go', 'package svc\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'head');
  const script = path.join(scripts, 'test_surface.py');

  const noMap = run(python, [script, repo, base, 'HEAD'], repo);
  assert.equal(noMap.status, 1, noMap.stdout);
  assert.match(noMap.stdout, /no --map was given/);

  write(repo, 'partial-map.md', '| test_label | covered by test_limit |\n');
  const partial = run(python, [script, repo, base, 'HEAD', '--map', path.join(repo, 'partial-map.md')], repo);
  assert.equal(partial.status, 1, partial.stdout);
  assert.match(partial.stdout, /removed \[UNMAPPED\] TestRetry/);
  assert.match(partial.stdout, /removed \[UNMAPPED\] keeps focus\b/);
  assert.match(partial.stdout, /removed \[mapped\] test_label/);
  assert.match(partial.stdout, /markers grew by 1/);

  write(repo, 'web/rules.spec.ts', "it('renders the card', () => {});\nit('keeps focus after refresh', () => {});\n");
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'unskip');
  write(repo, 'full-map.md', 'test_label -> deleted with dead code\nTestRetry -> moved to integration suite\nkeeps focus -> renamed to keeps focus after refresh\n');
  const mapped = run(python, [script, repo, base, 'HEAD', '--map', path.join(repo, 'full-map.md')], repo);
  assert.equal(mapped.status, 0, mapped.stdout);
  assert.match(mapped.stdout, /OK: every removed test is mapped/);
});

test('request_diff catches a changed parameter and a missing group, and passes identical captures', { skip: skipWithoutPython }, (t) => {
  const base = tempDir(t);
  const capture = (dir, name, body) => write(base, path.join(dir, `${name}.json`), JSON.stringify(body));
  for (const dir of ['baseline', 'same', 'changed']) {
    capture(dir, '1', { model: 'm1', stream: true, timeout: 30, messages: [{ role: 'user', content: `question from ${dir}` }] });
    if (dir !== 'changed') capture(dir, '2', { model: 'm2', stream: true, timeout: 30, messages: [] });
  }
  write(base, path.join('changed', '1.json'), JSON.stringify({ model: 'm1', stream: false, timeout: 30, messages: [] }));
  const script = path.join(scripts, 'request_diff.py');
  const same = run(python, [script, path.join(base, 'baseline'), path.join(base, 'same'), '--group', 'model'], base);
  assert.equal(same.status, 0, same.stdout);
  assert.match(same.stdout, /differences: 0/);
  const changed = run(python, [script, path.join(base, 'baseline'), path.join(base, 'changed'), '--group', 'model'], base);
  assert.equal(changed.status, 1, changed.stdout);
  assert.match(changed.stdout, /parameter differs: stream: true -> false/);
  assert.match(changed.stdout, /group only in baseline: model="m2"/);
});

test('shape_diff catches lost, added and retyped fields and missing event names', { skip: skipWithoutPython }, (t) => {
  const base = tempDir(t);
  write(base, 'baseline.jsonl', [
    JSON.stringify({ name: 'run.completed', duration_ms: 120, outcome: 'ok', tags: ['a'] }),
    JSON.stringify({ name: 'model.attempt', role: 'triage', tokens: 10 }),
  ].join('\n'));
  write(base, 'same.jsonl', [
    JSON.stringify({ name: 'run.completed', duration_ms: 95, outcome: 'failed', tags: ['b', 'c'] }),
    JSON.stringify({ name: 'model.attempt', role: 'answer', tokens: 7 }),
  ].join('\n'));
  write(base, 'changed.jsonl', [
    JSON.stringify({ name: 'run.completed', duration_ms: '120', status: 'ok', tags: ['a'] }),
  ].join('\n'));
  const script = path.join(scripts, 'shape_diff.py');
  const same = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'same.jsonl'), '--group', 'name'], base);
  assert.equal(same.status, 0, same.stdout);
  const changed = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'changed.jsonl'), '--group', 'name'], base);
  assert.equal(changed.status, 1, changed.stdout);
  assert.match(changed.stdout, /type changed: duration_ms: number -> str/);
  assert.match(changed.stdout, /field disappeared: outcome/);
  assert.match(changed.stdout, /field appeared: status/);
  assert.match(changed.stdout, /group only in baseline: "model.attempt"/);
  const names = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'changed.jsonl'), '--names-only', 'name'], base);
  assert.equal(names.status, 1, names.stdout);
  assert.match(names.stdout, /name no longer emitted: "model.attempt"/);
});

test('rate_compare passes equal builds and fails a worse pass rate or a latency regression', { skip: skipWithoutPython }, (t) => {
  const base = tempDir(t);
  const runs = (passes, total, seconds) => Array.from({ length: total }, (_, i) => JSON.stringify({ scenario: `S${i % 2}`, passed: i < passes, duration_s: seconds, tokens: 100 })).join('\n');
  write(base, 'baseline.jsonl', runs(20, 20, 10));
  write(base, 'equal.jsonl', runs(19, 20, 10.5));
  write(base, 'worse.jsonl', runs(6, 20, 10));
  write(base, 'slower.jsonl', runs(20, 20, 14));
  const script = path.join(scripts, 'rate_compare.py');
  const equal = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'equal.jsonl'), '--metric', 'tokens=0.1'], base);
  assert.equal(equal.status, 0, equal.stdout);
  assert.match(equal.stdout, /OK: no regression/);
  const worse = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'worse.jsonl')], base);
  assert.equal(worse.status, 1, worse.stdout);
  assert.match(worse.stdout, /FAIL: overall pass rate is lower/);
  const slower = run(python, [script, path.join(base, 'baseline.jsonl'), path.join(base, 'slower.jsonl')], base);
  assert.equal(slower.status, 1, slower.stdout);
  assert.match(slower.stdout, /FAIL: latency p50 regressed by 40%/);
});
