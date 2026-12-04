#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const mode = process.argv[2] || '';
const guardrailsPath = process.env.AI_AGENT_CONTRACT_GUARDRAILS
  || path.join(__dirname, 'guardrails.json');

// Keys whose value is file content written by a file tool, not a path or command. Their text is not scanned, so an
// agent can write a .gitignore or docs that name protected files; the target path in the same payload still is.
const CONTENT_KEYS = new Set(['content', 'new_string', 'old_string', 'new_str', 'old_str', 'new_source', 'file_text']);
const TOOL_CONTENT_KEYS = {
  edit_file: new Set(['target', 'replacement']),
};

const SHELL_ARGUMENT_KEYS = new Set([
  'cmd',
  'command',
  'command_line',
  'commandline',
  'script',
  'shell_command',
]);
const GLOB_ARGUMENT_KEYS = new Set([
  'file_pattern',
  'filepattern',
  'glob',
  'globs',
  'pathspec',
]);
const GLOB_TOOLS = new Set(['file_search', 'find_files', 'glob', 'search_files']);
const APPLY_PATCH_TOOLS = new Set(['apply_patch', 'applypatch']);

const GLOB_CHARACTERS = /[*?[]/;

function loadGuardrails() {
  const value = JSON.parse(fs.readFileSync(guardrailsPath, 'utf8'));
  const rules = {};
  for (const key of [
    'protectedBaseNames',
    'protectedBaseNamePrefixes',
    'protectedExtensions',
    'protectedPathFragments',
    'safeExampleMarkers',
  ]) {
    if (!Array.isArray(value[key]) || !value[key].every((item) => typeof item === 'string' && item.length > 0)) {
      throw new Error(`guardrails field ${key} must be an array of non-empty strings`);
    }
    rules[key] = value[key].map((item) => item.toLowerCase());
  }
  return rules;
}

function isContentKey(key, toolName) {
  const lowerKey = key.toLowerCase();
  if (CONTENT_KEYS.has(lowerKey)) {
    return true;
  }
  const toolKeys = TOOL_CONTENT_KEYS[toolName.toLowerCase()];
  return Boolean(toolKeys && toolKeys.has(lowerKey));
}

function normaliseName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

function toolMatches(toolName, expectedNames) {
  const normalised = normaliseName(toolName);
  for (const name of expectedNames) {
    if (normalised === name || normalised.endsWith(`_${name}`)) {
      return true;
    }
  }
  return false;
}

function isApplyPatchTool(toolName) {
  return toolMatches(toolName, APPLY_PATCH_TOOLS);
}

function patchPaths(value) {
  if (typeof value !== 'string') {
    throw new Error('apply_patch patch must be a string');
  }

  const paths = [];
  let opaqueHunk = false;
  let hunkCounts = null;
  for (const line of value.split(/\r?\n/)) {
    const applyPatchHeader = line.match(
      /^\*\*\*\s+(?:(?:Add|Update|Delete)\s+File|Move\s+to):\s*(.+?)\s*$/i,
    );
    if (applyPatchHeader) {
      paths.push(applyPatchHeader[1]);
      opaqueHunk = false;
      hunkCounts = null;
      continue;
    }

    if (/^\*\*\*/.test(line)) {
      if (!/^\*\*\*\s+(?:Begin Patch|End Patch|End of File)\s*$/i.test(line)) {
        throw new Error('apply_patch patch contains an unsupported control header');
      }
      if (/^\*\*\*\s+(?:Begin Patch|End Patch)\s*$/i.test(line)) {
        opaqueHunk = false;
        hunkCounts = null;
      }
      continue;
    }

    const gitDiffHeader = line.match(/^diff --git\s+(.+?)\s*$/);
    if (gitDiffHeader) {
      paths.push(gitDiffHeader[1]);
      opaqueHunk = false;
      hunkCounts = null;
      continue;
    }

    const unifiedHunkHeader = line.match(/^@@\s+-(?:\d+)(?:,(\d+))?\s+\+(?:\d+)(?:,(\d+))?\s+@@/);
    if (unifiedHunkHeader) {
      const nextCounts = [
        Number(unifiedHunkHeader[1] ?? 1),
        Number(unifiedHunkHeader[2] ?? 1),
      ];
      hunkCounts = nextCounts[0] === 0 && nextCounts[1] === 0 ? null : nextCounts;
      continue;
    }
    if (/^@@/.test(line)) {
      opaqueHunk = true;
      hunkCounts = null;
      continue;
    }

    if (hunkCounts) {
      if (line.startsWith('\\')) {
        continue;
      }
      if (line.startsWith(' ')) {
        hunkCounts[0] -= 1;
        hunkCounts[1] -= 1;
      } else if (line.startsWith('-')) {
        hunkCounts[0] -= 1;
      } else if (line.startsWith('+')) {
        hunkCounts[1] -= 1;
      } else {
        throw new Error('apply_patch unified diff hunk is invalid');
      }
      if (hunkCounts[0] < 0 || hunkCounts[1] < 0) {
        throw new Error('apply_patch unified diff hunk is invalid');
      }
      if (hunkCounts[0] === 0 && hunkCounts[1] === 0) {
        hunkCounts = null;
      }
      continue;
    }

    if (!opaqueHunk) {
      const unifiedDiffHeader = line.match(/^(?:---|\+\+\+)\s+(.+?)\s*$/);
      if (unifiedDiffHeader) {
        paths.push(unifiedDiffHeader[1]);
      }
    }
  }

  if (hunkCounts) {
    throw new Error('apply_patch unified diff hunk is incomplete');
  }
  if (paths.length === 0) {
    throw new Error('apply_patch patch is missing a recognised file header');
  }
  return paths;
}

function collectStrings(value, output = [], key = '', toolName = '', patchState = { inputs: 0 }) {
  if (isContentKey(key, toolName)) {
    return output;
  }
  if (isApplyPatchTool(toolName) && key.toLowerCase() === 'patch') {
    patchState.inputs += 1;
    for (const filePath of patchPaths(value)) {
      output.push({ key: 'patch_path', value: filePath });
    }
    return output;
  }
  if (typeof value === 'string') {
    output.push({ key, value });
  } else if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, output, key, toolName, patchState);
    }
  } else if (value && typeof value === 'object') {
    for (const [childKey, item] of Object.entries(value)) {
      collectStrings(item, output, childKey, toolName, patchState);
    }
  }
  return output;
}

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function parsePayload(input) {
  const payload = JSON.parse(input || '{}');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('hook payload must be a JSON object');
  }
  return payload;
}

function toolArguments(payload) {
  let value = payload.tool_input
    ?? payload.toolInput
    ?? payload.tool_args
    ?? payload.toolArgs
    ?? payload.toolCall?.args
    ?? {};
  if (typeof value === 'string') {
    value = JSON.parse(value);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('tool arguments must be a JSON object');
  }
  return value;
}

function toolNameFromPayload(payload) {
  const value = payload.tool_name || payload.toolName || payload.toolCall?.name || '';
  if (typeof value !== 'string') {
    throw new Error('tool name must be a string');
  }
  return value;
}

function stringsFromPayload(payload) {
  const toolName = toolNameFromPayload(payload);
  const patchState = { inputs: 0 };
  const entries = collectStrings(toolArguments(payload), [], '', toolName, patchState);
  if (isApplyPatchTool(toolName) && patchState.inputs === 0) {
    throw new Error('apply_patch tool arguments are missing patch text');
  }
  return { entries, toolName };
}

function normaliseToken(token) {
  return token.replace(/\\/g, '/').toLowerCase();
}

function baseNameOf(normalised) {
  const parts = normalised.split('/').filter(Boolean);
  return parts[parts.length - 1] || normalised;
}

// A template copy ends in a safe marker extension, for example a protected name followed by `.example`.
function isSafeExample(baseName, rules) {
  const segments = baseName.split('.');
  return segments.length > 1 && rules.safeExampleMarkers.includes(segments[segments.length - 1]);
}

function matchesFragment(normalised, fragment) {
  if (normalised.includes(fragment)) {
    return true;
  }
  if (!fragment.endsWith('/')) {
    return false;
  }
  const directory = fragment.slice(0, -1);
  return normalised === directory || normalised.endsWith(`/${directory}`);
}

function isSensitiveToken(token, rules) {
  const normalised = normaliseToken(token);
  const baseName = baseNameOf(normalised);

  if (isSafeExample(baseName, rules)) {
    return false;
  }

  return rules.protectedBaseNames.includes(baseName)
    || rules.protectedBaseNamePrefixes.some((prefix) => baseName.startsWith(prefix))
    || rules.protectedExtensions.some((extension) => baseName.endsWith(extension))
    || rules.protectedPathFragments.some((fragment) => matchesFragment(normalised, fragment));
}

function pathTokens(input) {
  return normaliseToken(input)
    .split(/[^a-z0-9_.\\/~:-]+/)
    .filter(Boolean);
}

function expandBraces(word, budget = { remaining: 64 }) {
  const match = word.match(/^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/);
  if (!match || budget.remaining <= 0) {
    return [word];
  }
  return match[2].split(',').flatMap((option) => {
    budget.remaining -= 1;
    return expandBraces(`${match[1]}${option}${match[3]}`, budget);
  });
}

// Shell words after quote removal and brace expansion, so split or quoted names collapse to what the shell opens.
function shellWords(input) {
  const unquoted = input.replace(/\\(.)/g, '$1').replace(/['"]/g, '');
  return unquoted
    .split(/[\s;|&<>()`=$]+/)
    .filter(Boolean)
    .flatMap((word) => expandBraces(word));
}

function globToRegExp(glob) {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index];
    if (character === '*') {
      source += '[^/]*';
    } else if (character === '?') {
      source += '[^/]';
    } else if (character === '[') {
      const close = glob.indexOf(']', index + 1);
      if (close === -1) {
        source += '\\[';
      } else {
        source += `[${glob.slice(index + 1, close).replace(/[\\\]]/g, '\\$&')}]`;
        index = close;
      }
    } else {
      source += character.replace(/[.+^${}()|\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

function literalLengthOf(segment) {
  return segment.replace(/\[[^\]]*\]|[*?]/g, '').length;
}

function stemOf(baseName) {
  const dot = baseName.lastIndexOf('.');
  return dot > 0 ? baseName.slice(0, dot) : baseName;
}

// A glob word is sensitive when the shell could expand it to a protected name. Shell globs only match dot files
// when the pattern itself starts with a dot; protected-extension globs need two literal characters; non-dot protected
// basenames need two literal characters in the filename stem so ordinary extension globs stay usable.
function isSensitiveGlob(word, rules) {
  const baseName = baseNameOf(normaliseToken(word));
  if (!GLOB_CHARACTERS.test(baseName)) {
    return false;
  }
  let pattern;
  try {
    pattern = globToRegExp(baseName);
  } catch {
    return true;
  }
  const literalLength = literalLengthOf(baseName);
  const stemLiteralLength = literalLengthOf(stemOf(baseName));
  const dotCandidates = [
    ...rules.protectedBaseNames.filter((name) => name.startsWith('.')),
    ...rules.protectedBaseNamePrefixes.filter((prefix) => prefix.startsWith('.')).map((prefix) => `${prefix}local`),
  ];
  const nonDotNames = [
    ...rules.protectedBaseNames.filter((name) => !name.startsWith('.')),
    ...rules.protectedBaseNamePrefixes.filter((prefix) => !prefix.startsWith('.')).map((prefix) => `${prefix}local`),
  ];
  return dotCandidates.some((name) => baseName.startsWith('.') && pattern.test(name) && !isSafeExample(name, rules))
    || (literalLength >= 2 && rules.protectedExtensions.some((extension) => pattern.test(`file${extension}`)))
    || (stemLiteralLength >= 2 && nonDotNames.some((name) => pattern.test(name) && !isSafeExample(name, rules)));
}

function evaluatePayload(payload, rules) {
  const { entries, toolName } = stringsFromPayload(payload);
  const hasSensitiveFile = entries.some(({ value }) => (
    pathTokens(value).some((token) => isSensitiveToken(token, rules))
  )) || entries.some(({ key, value }) => {
    const normalisedKey = normaliseName(key);
    const isShellArgument = SHELL_ARGUMENT_KEYS.has(normalisedKey);
    const isGlobArgument = GLOB_ARGUMENT_KEYS.has(normalisedKey)
      || (toolMatches(toolName, GLOB_TOOLS) && normalisedKey === 'pattern');
    if (!isShellArgument && !isGlobArgument) {
      return false;
    }
    return shellWords(value).some((word) => isSensitiveToken(word, rules) || isSensitiveGlob(word, rules));
  });
  if (hasSensitiveFile) {
    return {
      blocked: true,
      reason: 'Blocked sensitive file access by local policy hook',
    };
  }

  return { blocked: false, reason: '' };
}

function evaluateInput(input) {
  try {
    return evaluatePayload(parsePayload(input), loadGuardrails());
  } catch {
    return {
      blocked: true,
      reason: 'Blocked invalid local policy hook input',
    };
  }
}

function writeCopilotDecision(reason) {
  process.stdout.write(JSON.stringify({
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  }));
}

function runCopilotPreTool() {
  const result = evaluateInput(readStdin());
  if (result.blocked) {
    writeCopilotDecision(result.reason);
  }
}

function runAntigravityPreTool() {
  const result = evaluateInput(readStdin());
  if (result.blocked) {
    process.stdout.write(JSON.stringify({
      decision: 'deny',
      reason: result.reason,
    }));
    return;
  }
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

function runBlockingPreTool() {
  const result = evaluateInput(readStdin());
  if (result.blocked) {
    console.error(result.reason);
    process.exit(2);
  }
}

if (mode === 'copilot-pre-tool') {
  runCopilotPreTool();
} else if (mode === 'antigravity-pre-tool') {
  runAntigravityPreTool();
} else if (mode === 'codex-pre-tool' || mode === 'claude-pre-tool') {
  runBlockingPreTool();
} else {
  console.error('Usage: guard.js <copilot-pre-tool|antigravity-pre-tool|codex-pre-tool|claude-pre-tool>');
  process.exit(64);
}
