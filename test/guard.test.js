const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const guard = path.join(root, 'scripts', 'guard.js');
const guardrails = path.join(root, 'core', 'guardrails.json');

function runGuard(mode, input, rulesPath = guardrails) {
  return spawnSync(process.execPath, [guard, mode], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      AI_AGENT_CONTRACT_GUARDRAILS: rulesPath,
    },
    input,
  });
}

test('malformed hook input fails closed for each output protocol', () => {
  const copilot = runGuard('copilot-pre-tool', '{');
  assert.equal(copilot.status, 0);
  assert.equal(JSON.parse(copilot.stdout).permissionDecision, 'deny');
  assert.match(copilot.stdout, /invalid local policy hook input/i);

  const antigravity = runGuard('antigravity-pre-tool', '{');
  assert.equal(antigravity.status, 0);
  assert.equal(JSON.parse(antigravity.stdout).decision, 'deny');
  assert.match(antigravity.stdout, /invalid local policy hook input/i);

  for (const mode of ['codex-pre-tool', 'claude-pre-tool']) {
    const result = runGuard(mode, '{');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /invalid local policy hook input/i);
  }
});

test('an unreadable rule file is reported separately from invalid tool input', () => {
  const result = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'edit',
    toolArgs: { path: '/repo/test_foo.py', new_str: 'pass' },
  }), path.join(guardrails, 'missing.json'));
  const decision = JSON.parse(result.stdout);
  assert.equal(decision.permissionDecision, 'deny');
  assert.match(decision.permissionDecisionReason, /could not load its guardrails configuration/i);
});

test('guard blocks protected paths without policing unrelated commands', () => {
  const protectedPath = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'readFile',
    toolArgs: { path: '.env.local' },
  }));
  assert.equal(JSON.parse(protectedPath.stdout).permissionDecision, 'deny');

  const unrelatedCommand = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'bash',
    toolArgs: { command: 'git reset --hard HEAD' },
  }));
  assert.equal(unrelatedCommand.stdout, '');
});

test('Antigravity guard enforces protected paths on toolCall payloads', () => {
  const blockedRead = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '1', name: 'read_file', args: { Path: '/workspace/app/.env.local' } },
  }));
  assert.equal(blockedRead.status, 0);
  assert.equal(JSON.parse(blockedRead.stdout).decision, 'deny');

  const blockedCommand = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '2', name: 'run_command', args: { CommandLine: 'cat .env.production' } },
  }));
  assert.equal(blockedCommand.status, 0);
  assert.equal(JSON.parse(blockedCommand.stdout).decision, 'deny');

  const allowedExample = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '3', name: 'read_file', args: { Path: '/workspace/app/.env.example' } },
  }));
  assert.equal(allowedExample.status, 0);
  assert.deepEqual(JSON.parse(allowedExample.stdout), { decision: 'allow' });

  const allowedCommand = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '4', name: 'run_command', args: { CommandLine: 'git reset --hard HEAD' } },
  }));
  assert.equal(allowedCommand.status, 0);
  assert.deepEqual(JSON.parse(allowedCommand.stdout), { decision: 'allow' });
});

// Every protected name below is read from guardrails.json, so each listed rule is exercised without repeating it here.
const rules = JSON.parse(fs.readFileSync(guardrails, 'utf8'));
const envName = rules.protectedBaseNames[0];
const envPrefix = rules.protectedBaseNamePrefixes[0];
const claude = (toolName, input) => runGuard('claude-pre-tool', JSON.stringify({ tool_name: toolName, tool_input: input }));
const copilotTool = (toolName, toolArgs) => runGuard('copilot-pre-tool', JSON.stringify({ toolName, toolArgs }));
const isBlocked = (result) => result.status === 2;
const isAllowed = (result) => result.status === 0;

test('guard matches protected names in any letter case', () => {
  for (const name of rules.protectedBaseNames) {
    assert.ok(isBlocked(claude('Read', { file_path: `/repo/${name.toUpperCase()}` })), name);
  }
  for (const extension of rules.protectedExtensions) {
    assert.ok(isBlocked(claude('Bash', { command: `cat key${extension.toUpperCase()}` })), extension);
  }
  const copilot = runGuard('copilot-pre-tool', JSON.stringify({ toolName: 'readFile', toolArgs: { path: envName.toUpperCase() } }));
  assert.equal(JSON.parse(copilot.stdout).permissionDecision, 'deny');
});

test('guard protects every variant of the environment file prefix', () => {
  for (const suffix of ['production.local', 'development.local', 'dev', 'prod', 'uat']) {
    assert.ok(isBlocked(claude('Read', { file_path: `${envPrefix}${suffix}` })), suffix);
  }
});

test('template copies with a safe marker stay readable, and nothing else is unlocked', () => {
  for (const marker of rules.safeExampleMarkers) {
    assert.ok(isAllowed(claude('Read', { file_path: `${envName}.${marker}` })), marker);
    assert.ok(isAllowed(claude('Read', { file_path: `${envName}.${marker}`.toUpperCase() })), marker);
    assert.ok(isAllowed(claude('Bash', { command: `cp ${envName}.${marker} /tmp/copy` })), marker);
  }
  const phpName = rules.protectedBaseNames.find((name) => name.endsWith('.php'));
  assert.ok(isBlocked(claude('Read', { file_path: phpName })));
  assert.ok(isAllowed(claude('Read', { file_path: `${phpName}.${rules.safeExampleMarkers[3]}` })));
  assert.ok(isBlocked(claude('Read', { file_path: `${envPrefix}${rules.safeExampleMarkers[0]}.local` })));
  assert.ok(isBlocked(claude('Read', { file_path: `${rules.safeExampleMarkers[0]}${rules.protectedExtensions[0]}` })));
});

test('guard resolves quoting, braces and globs the shell would expand to a protected name', () => {
  const words = [
    `${envName.slice(0, 2)}''${envName.slice(2)}`,
    `"${envName.slice(0, 2)}"${envName.slice(2)}`,
    `${envName.slice(0, 2)}\\${envName.slice(2)}`,
    `${envName.slice(0, 2)}{${envName[2]},x}${envName.slice(3)}`,
    `${envName.slice(0, -1)}*`,
    `${envName.slice(0, -1)}?`,
    `${envName.slice(0, -1)}[${envName.slice(-1)}]`,
    '.*',
    `*${rules.protectedExtensions[0]}`,
  ];
  for (const word of words) {
    assert.ok(isBlocked(claude('Bash', { command: `cat ${word}` })), word);
  }
});

test('ordinary globs and commands stay usable', () => {
  const phpName = rules.protectedBaseNames.find((name) => !name.startsWith('.') && name.includes('.'));
  const phpExt = path.extname(phpName);
  const phpGlob = `*${phpExt}`;
  for (const command of [
    'ls *',
    'grep -n TODO src/*',
    'rm -f build/*.log',
    'cat README.md',
    'git status',
    'npm test -- --grep "*.test.js"',
    `rg -g '${phpGlob}' FrozenTime src/ tests/ templates/`,
    `find src -name '${phpGlob}'`,
    `echo '${envName}'`,
    `printf '%s\\n' '${envName}' > notes.txt`,
    `rg -F '${envName}' test_foo.py`,
  ]) {
    assert.ok(isAllowed(claude('Bash', { command })), command);
  }
  const copilotGrep = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'grep',
    toolArgs: JSON.stringify({ pattern: '\\b(FrozenTime|FrozenDate)\\b', glob: phpGlob }),
  }));
  assert.equal(copilotGrep.stdout, '');

  const stemPrefix = phpName.slice(0, 4);
  const stemSuffix = phpName.slice(phpName.length - phpExt.length - 5);
  for (const word of [`${stemPrefix}*${phpExt}`, `*${stemSuffix}`]) {
    assert.ok(isBlocked(claude('Bash', { command: `cat ${word}` })), word);
  }
  assert.ok(isBlocked(claude('Bash', { command: `rg -F 'TODO' ${envName}` })));
  assert.ok(isBlocked(claude('Bash', { command: `rg --file=patterns.txt ${envName}` })));
  assert.ok(isBlocked(claude('Bash', { command: `rg --files ${envName}` })));
});

test('Copilot checks literal file paths and search globs, not descriptions or search text', () => {
  const mentionedFile = `/repo/${envName}`;
  const safeEdit = copilotTool('edit', {
    path: `/repo/report ${envName} notes.py`,
    description: `Document ${mentionedFile}`,
    newStr: 'value = object.key',
  });
  assert.equal(safeEdit.status, 0);
  assert.equal(safeEdit.stdout, '');

  const safeSearch = copilotTool('grep', { path: '/repo/test_foo.py', pattern: mentionedFile });
  assert.equal(safeSearch.status, 0);
  assert.equal(safeSearch.stdout, '');

  const protectedSearch = copilotTool('grep', { glob: `${envName.slice(0, -1)}*`, pattern: 'TODO' });
  assert.equal(JSON.parse(protectedSearch.stdout).permissionDecision, 'deny');
});

test('stringified Copilot tool arguments keep edit content out of the path scan', () => {
  const safeEdit = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'edit',
    toolArgs: JSON.stringify({
      path: '/repo/test_foo.py',
      old_str: 'before',
      new_str: `children = ["missing-child"]\nvalue = object.key\nignored = "${envName}"`,
    }),
  }));
  assert.equal(safeEdit.stdout, '');

  const protectedTarget = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'edit',
    toolArgs: JSON.stringify({
      path: `/repo/${envName}`,
      new_str: 'SAFE=1',
    }),
  }));
  assert.equal(JSON.parse(protectedTarget.stdout).permissionDecision, 'deny');

  const malformedArguments = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'edit',
    toolArgs: '{',
  }));
  assert.equal(malformedArguments.status, 0);
  assert.equal(malformedArguments.stdout, '');
  assert.match(malformedArguments.stderr, /could not decode tool arguments/i);
});

test('apply_patch scans file headers instead of patch contents', () => {
  const safePatch = [
    '*** Begin Patch',
    '*** Update File: test_foo.py',
    '@@',
    '+children = ["missing-child"]',
    '+value = object.key',
    `+ignored = "${envName}"`,
    `+example = "*** Move to: ${envName}"`,
    '*** End Patch',
  ].join('\n');
  const safeEdit = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'apply_patch',
    toolArgs: JSON.stringify({ patch: safePatch }),
  }));
  assert.equal(safeEdit.stdout, '');

  const rawEdit = runGuard('copilot-pre-tool', JSON.stringify({ tool_name: 'Edit', tool_input: safePatch }));
  assert.equal(rawEdit.status, 0);
  assert.equal(rawEdit.stdout, '');

  const rawProtectedEdit = copilotTool('apply_patch', `*** Begin Patch\n*** Delete File: ${envName}\n*** End Patch`);
  assert.equal(JSON.parse(rawProtectedEdit.stdout).permissionDecision, 'deny');

  const safeUnifiedEdit = runGuard('copilot-pre-tool', JSON.stringify({
    toolName: 'applyPatch',
    toolArgs: {
      patch: [
        'diff --git a/test_foo.py b/test_foo.py',
        '--- a/test_foo.py',
        '+++ b/test_foo.py',
        '@@ -1 +1,3 @@',
        `--- ${envName}`,
        '+children = ["missing-child"]',
        '+value = object.key',
        `+++ ${envName}`,
      ].join('\n'),
    },
  }));
  assert.equal(safeUnifiedEdit.stdout, '');

  for (const patch of [
    `*** Begin Patch\n*** Update File: ${envName}\n@@\n-SAFE=0\n+SAFE=1\n*** End Patch`,
    `*** Begin Patch\n*** Update File: config.py\n*** Move to: ${envName}\n@@\n-value = 0\n+value = 1\n*** End Patch`,
    `diff --git a/config.py b/${envName}\n--- a/config.py\n+++ b/${envName}\n@@ -1 +1 @@\n-old\n+new`,
    `--- a/config.py\n+++ b/config.py\n@@ -1 +1 @@\n-old\n+new\n--- a/backup.py\n+++ b/${envName}\n@@ -1 +1 @@\n-old\n+new`,
  ]) {
    const blockedEdit = runGuard('copilot-pre-tool', JSON.stringify({
      toolName: 'apply_patch',
      toolArgs: { patch },
    }));
    assert.equal(JSON.parse(blockedEdit.stdout).permissionDecision, 'deny', patch);
  }

  const unrecognizedPatch = copilotTool('apply_patch', { patch: `Mention of ${envName}` });
  assert.equal(unrecognizedPatch.status, 0);
  assert.equal(unrecognizedPatch.stdout, '');
  assert.match(unrecognizedPatch.stderr, /no recognized file headers/i);
});

test('file content may name protected files while the target path is still checked', () => {
  assert.ok(isAllowed(claude('Write', { file_path: '/repo/.gitignore', content: `${envName}\n${envPrefix}*\n` })));
  assert.ok(isAllowed(claude('Edit', { file_path: '/repo/README.md', old_string: 'x', new_string: `Never commit ${envName}.` })));
  assert.ok(isAllowed(claude('MultiEdit', { file_path: '/repo/docs.md', edits: [{ old_string: 'a', new_string: envName }] })));
  assert.ok(isBlocked(claude('Write', { file_path: `/repo/${envName}`, content: 'SAFE=1' })));
  assert.ok(isBlocked(claude('Edit', { file_path: `/repo/${envPrefix}local`, old_string: 'a', new_string: 'b' })));
  assert.ok(isBlocked(claude('Bash', { command: `printf 'x' > ${envName}` })));

  const agyWriteOk = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '5', name: 'write_file', args: { Path: '/repo/.gitignore', Content: `${envName}\n${envPrefix}*\n` } },
  }));
  assert.deepEqual(JSON.parse(agyWriteOk.stdout), { decision: 'allow' });

  const agyEditOk = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '6', name: 'edit_file', args: { Path: '/repo/README.md', Target: `old ${envName}`, Replacement: `new ${envName}` } },
  }));
  assert.deepEqual(JSON.parse(agyEditOk.stdout), { decision: 'allow' });

  const agyEditBlockedPath = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '7', name: 'edit_file', args: { Path: `/repo/${envName}`, Target: 'a', Replacement: 'b' } },
  }));
  assert.equal(JSON.parse(agyEditBlockedPath.stdout).decision, 'deny');

  const agyOtherToolTarget = runGuard('antigravity-pre-tool', JSON.stringify({
    toolCall: { id: '8', name: 'copy_file', args: { Target: `/repo/${envName}` } },
  }));
  assert.equal(JSON.parse(agyOtherToolTarget.stdout).decision, 'deny');
});

test('guard protects common credential stores and key formats', () => {
  for (const fragment of rules.protectedPathFragments) {
    const target = fragment.endsWith('/') ? `~/${fragment}item` : `~/${fragment}`;
    assert.ok(isBlocked(claude('Read', { file_path: target })), target);
    if (fragment.endsWith('/')) {
      assert.ok(isBlocked(claude('Bash', { command: `ls ~/${fragment.slice(0, -1)}` })), fragment);
    }
  }
  for (const extension of rules.protectedExtensions) {
    assert.ok(isBlocked(claude('Bash', { command: `openssl x509 -in cert${extension}` })), extension);
  }

  assert.ok(isAllowed(claude('Read', { file_path: '/repo/archive.ssh/notes.txt' })));
  assert.ok(isAllowed(claude('Read', { file_path: '/repo/.aws/credentials-notes.txt' })));
});
