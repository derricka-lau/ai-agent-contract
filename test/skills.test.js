const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('canonical skill catalogue contains only focused, non-duplicated skills', () => {
  const skills = fs.readdirSync(path.join(root, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  assert.deepEqual(skills, [
    'decision-ledger',
    'golang',
    'implement-mode',
    'java',
    'migration-mode',
    'php-cakephp',
    'plan-mode',
    'python',
    'review-risk',
    'rust',
    'typescript-react',
    'web-research',
  ]);
});

test('language skills enforce strict concrete typing and forbid unnecessary top types', () => {
  const expectedRules = [
    ['golang', /interface\{\}/, /concrete/i, /go test/],
    ['java', /\bObject\b/, /raw types/i, /JUnit/i],
    ['php-cakephp', /\bmixed\b/, /covariant/i, /phpunit/i],
    ['python', /typing\.Any/, /covariant/i, /pytest/],
    ['rust', /dyn Any/, /serde_json::Value/, /cargo test/],
    ['typescript-react', /\bany\b/, /\bunknown\b/, /strict: true/],
  ];

  for (const [name, topTypePattern, narrowingPattern, testToolPattern] of expectedRules) {
    const content = fs.readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8');
    assert.match(content, new RegExp(`^name:\\s*${name}$`, 'm'), `${name} frontmatter name mismatch`);
    assert.match(content, /^description:\s*.+/m, `${name} missing frontmatter description`);
    assert.match(content, topTypePattern, `${name} missing top-type restriction`);
    assert.match(content, narrowingPattern, `${name} missing narrowing/concrete return guidance`);
    assert.match(content, testToolPattern, `${name} missing test command/tool guidance`);
  }
});

test('web-research skill is strictly opt-in and tool-agnostic across frontmatter and body', () => {
  const content = fs.readFileSync(path.join(root, 'skills', 'web-research', 'SKILL.md'), 'utf8');
  const description = content.match(/^description:\s*(.+)$/m)?.[1] || '';

  assert.match(description, /explicitly invokes web-research/i);
  assert.doesNotMatch(content, /every message|no exceptions|today in history/i);
  assert.doesNotMatch(content, /antml:cite|\bweb_search\b|\bweb_fetch\b/i);
  assert.doesNotMatch(content, /March 2026/);
  assert.match(content, /Quick \(default\)/);
  assert.match(content, /Deep /);
  assert.match(content, /Official \/ primary-source priority/);
});

test('decision-ledger and review-risk skills provide concrete on-demand procedures', () => {
  const ledger = fs.readFileSync(path.join(root, 'skills', 'decision-ledger', 'SKILL.md'), 'utf8');
  assert.match(ledger, /## Required Format/);
  assert.match(ledger, /## Scope Anchors/);
  assert.match(ledger, /## Granularity/);

  const review = fs.readFileSync(path.join(root, 'skills', 'review-risk', 'SKILL.md'), 'utf8');
  assert.match(review, /## Checklist/);
  assert.match(review, /## Severity Rubric/);
  assert.match(review, /## Output Format/);
});

test('plan-mode and implement-mode define two-session commit-by-commit handoff', () => {
  const plan = fs.readFileSync(path.join(root, 'skills', 'plan-mode', 'SKILL.md'), 'utf8');
  assert.match(plan, /explicitly invokes plan-mode/i);
  assert.match(plan, /web-research/);
  assert.match(plan, /git rev-parse --git-path agent-plans\//);
  assert.match(plan, /Read-only on repository source files/i);
  assert.match(plan, /Commit-By-Commit Plan/);
  assert.match(plan, /Approved Decisions/);
  assert.match(plan, /\*\*Roles:\*\*/);
  assert.match(plan, /### Step 1:/);
  assert.match(plan, /#### Commit 1\.1:/);
  assert.match(plan, /#### Review point 1/);
  assert.match(plan, /same commit as its implementation/i);
  assert.match(plan, /every commit gets its own review round before it lands/i);
  assert.match(plan, /walk the user through every planned commit/i);

  const impl = fs.readFileSync(path.join(root, 'skills', 'implement-mode', 'SKILL.md'), 'utf8');
  assert.match(impl, /explicitly invokes implement-mode/i);
  assert.match(impl, /git rev-parse --git-path agent-plans/);
  assert.match(impl, /strictly one pending .* commit at a time/i);
  assert.match(impl, /same commit as its implementation/i);
  assert.match(impl, /Never push/);
  assert.match(impl, /stop at the step's review point/i);
  assert.match(impl, /Do not start the next step until the user explicitly signs off/i);
  assert.match(impl, /leave changes uncommitted/i);
  assert.match(impl, /Do not run `git commit`/i);
  assert.match(impl, /HEAD\^\{tree\}/);
});

test('plan-mode owns the step review role with a change-by-change report', () => {
  const skillRoot = path.join(root, 'skills', 'plan-mode');
  const plan = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  const description = plan.match(/^description:\s*(.+)$/m)?.[1] || '';
  assert.match(description, /review a step of a saved plan/i);
  assert.match(plan, /## Review Role/);
  assert.ok(plan.includes('`references/review.md`'), 'SKILL.md does not link references/review.md');

  const review = fs.readFileSync(path.join(skillRoot, 'references', 'review.md'), 'utf8');
  assert.match(review, /## Change-By-Change Report/);
  assert.match(review, /^## Verdict Rules$/m);
  assert.match(review, /untraced/i);
  assert.match(review, /snapshot SHA/i);
  assert.match(review, /scripts\/snapshot\.sh/);
  assert.match(review, /git log --format='%h %s'/);
  assert.match(review, /1-to-1/);
  assert.match(review, /same commit as its implementation/i);
  assert.match(review, /`review-risk`/);

  const impl = fs.readFileSync(path.join(root, 'skills', 'implement-mode', 'SKILL.md'), 'utf8');
  const combinedWords = [plan, review, impl]
    .reduce((sum, text) => sum + text.trim().split(/\s+/).length, 0);
  assert.ok(combinedWords < 2000, `plan/review/implement skills should stay concise (got ${combinedWords} words)`);
});

test('plan-mode lists every test case and edge case for approval before implementation', () => {
  const read = (...parts) => fs.readFileSync(path.join(root, 'skills', ...parts), 'utf8');
  const plan = read('plan-mode', 'SKILL.md');
  assert.match(plan, /## Test Cases/);
  for (const item of ['Empty or missing input', 'Boundaries and limits', 'Invalid or malformed input', 'Error and failure paths',
    'Permissions and trust boundaries', 'Concurrency, ordering and repeated runs', 'Compatibility']) {
    assert.ok(plan.includes(`**${item}:**`), `edge-case checklist is missing ${item}`);
  }
  assert.match(plan, /not applicable: <reason>/);
  assert.match(plan, /descriptions, not test code/i);
  assert.match(plan, /\*\*Test cases:\*\*/);
  assert.match(plan, /user has approved the `Test Cases` table/i);
  assert.match(read('plan-mode', 'references', 'review.md'), /test case ID/i);
  assert.match(read('implement-mode', 'SKILL.md'), /only the test cases the plan assigns/i);
});

test('migration-mode is a plan-mode sub-role chosen by plan type', () => {
  const read = (...parts) => fs.readFileSync(path.join(root, 'skills', ...parts), 'utf8');
  const plan = read('plan-mode', 'SKILL.md');
  assert.match(plan, /\*\*Plan type:\*\* `standard` \| `migration`/);
  assert.ok(plan.includes('`migration-mode`'), 'plan-mode does not route to migration-mode');
  assert.ok(read('plan-mode', 'references', 'review.md').includes('`migration-mode`'), 'the review does not apply migration-mode');
  assert.ok(read('implement-mode', 'SKILL.md').includes('`migration-mode`'), 'implement-mode does not apply migration-mode');

  const migration = read('migration-mode', 'SKILL.md');
  const description = migration.match(/^description:\s*(.+)$/m)?.[1] || '';
  assert.match(description, /plan-mode/);
  assert.match(migration, /sub-role of `plan-mode`/);
  assert.match(migration, /each step is exactly one commit/i);
  assert.match(plan, /In a `migration` plan, each step is exactly one commit/);
});

test('plan-mode ships and documents the general verification scripts', () => {
  const skillRoot = path.join(root, 'skills', 'plan-mode');
  const content = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  const scripts = fs.readdirSync(path.join(skillRoot, 'scripts')).sort();
  assert.deepEqual(scripts, ['ci_in_image.sh', 'snapshot.sh']);
  for (const script of scripts) {
    assert.ok(content.includes(`\`scripts/${script}`), `SKILL.md does not document ${script}`);
  }
});

test('migration-mode is opt-in, gated and ships its proof scripts and references', () => {
  const skillRoot = path.join(root, 'skills', 'migration-mode');
  const content = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  const description = content.match(/^description:\s*(.+)$/m)?.[1] || '';

  assert.match(description, /explicitly invokes migration-mode/i);
  for (const gate of ['G0 Baseline', 'G1 Inventory', 'G2 Pin first', 'G3 Like-for-like cutover', 'G4 Framework-native audit',
    'G5 Intentional changes', 'G6 Structural moves', 'G7 Dead code', 'G8 Dependencies', 'G9 Live comparison', 'G10 Finish']) {
    assert.ok(content.includes(gate), `missing gate: ${gate}`);
  }
  assert.match(content, /Raise improvements proactively/);
  assert.match(content, /Never bend a pin/);

  const scripts = fs.readdirSync(path.join(skillRoot, 'scripts')).sort();
  assert.deepEqual(scripts, ['ast_move_check.py', 'import_bindings.py', 'mutants.py', 'rate_compare.py', 'reachability.py',
    'request_diff.py', 'shape_diff.py', 'test_surface.py']);
  for (const script of [...scripts, 'plan-mode/scripts/snapshot.sh', 'plan-mode/scripts/ci_in_image.sh']) {
    assert.ok(content.includes(`\`${script}`), `SKILL.md does not document ${script}`);
  }
  const references = fs.readdirSync(path.join(skillRoot, 'references')).sort();
  assert.deepEqual(references, ['failure-modes.md', 'implementer-prompt.md', 'migration-types.md', 'proof-contracts.md']);
  for (const reference of references) {
    assert.ok(content.includes(`references/${reference}`), `SKILL.md does not link ${reference}`);
  }
  const prompt = fs.readFileSync(path.join(skillRoot, 'references', 'implementer-prompt.md'), 'utf8');
  assert.match(prompt, /Precondition: HEAD is/);
  assert.match(prompt, /Fail-First Pattern/);
});

test('migration-mode stays language-neutral and proves its own proofs', () => {
  const skillRoot = path.join(root, 'skills', 'migration-mode');
  const skill = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  assert.match(skill, /Prove the proofs/);
  assert.match(skill, /## Statistical Protocol/);
  assert.match(skill, /any language and framework/);

  const contracts = fs.readFileSync(path.join(skillRoot, 'references', 'proof-contracts.md'), 'utf8');
  for (const section of ['## Prove The Proof', '### Move Proof', '### Binding Proof', '### Reachability Proof', '## Behavioural Proofs']) {
    assert.ok(contracts.includes(section), `proof-contracts.md is missing ${section}`);
  }
  for (const proof of ['Contract:', 'Must catch:', 'Known-bad fixture']) {
    assert.ok(contracts.split(proof).length > 3, `every structural proof needs a ${proof} line`);
  }

  const types = fs.readFileSync(path.join(skillRoot, 'references', 'migration-types.md'), 'utf8');
  for (const kind of ['Framework Or SDK Swap', 'Language Or Runtime Upgrade', 'Database, ORM Or Data Store', 'UI Framework Or Design System',
    'API Or Protocol Version', 'Platform Or Infrastructure Move', 'Architecture Change', 'Build Tooling Or Bulk Dependency Upgrade']) {
    assert.ok(types.includes(`## ${kind}`), `migration-types.md is missing ${kind}`);
  }
});
