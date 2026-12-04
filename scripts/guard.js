#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const mode = process.argv[2] || '';
const guardrailsPath = process.env.AI_AGENT_CONTRACT_GUARDRAILS
  || path.join(__dirname, 'guardrails.json');

const PATH_ARGUMENT_KEYS = new Set([
  'path', 'paths', 'file', 'files', 'filepath', 'filepaths', 'filename', 'filenames',
  'directory', 'directorypath', 'folderpath', 'targetfile', 'targetpath', 'sourcepath',
  'destinationpath', 'oldpath', 'newpath', 'cwd', 'workdir', 'workingdirectory',
]);
const TRANSFER_ARGUMENT_KEYS = new Set(['source', 'src', 'target', 'destination', 'dest']);
const TRANSFER_TOOLS = new Set(['copy', 'copy_file', 'move', 'move_file', 'rename', 'rename_file']);
const SHELL_ARGUMENT_KEYS = new Set(['cmd', 'command', 'commandline', 'shellcommand']);
const SHELL_TOOLS = new Set([
  'bash', 'powershell', 'shell', 'terminal', 'run_command', 'exec_command', 'shell_command', 'run_in_terminal',
]);
const SEARCH_COMMANDS = new Set(['grep', 'egrep', 'fgrep', 'rg']);
const GLOB_ARGUMENT_KEYS = new Set(['filepattern', 'glob', 'globs', 'pathspec']);
const GLOB_TOOLS = new Set(['glob', 'find_files']);
const APPLY_PATCH_TOOLS = new Set(['apply_patch', 'applypatch']);

const GLOB_CHARACTERS = /[*?[]/;
const PATCH_FILE_HEADER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/;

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

function toolMatches(toolName, expectedNames) {
  const normalised = toolName.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_');
  for (const name of expectedNames) {
    if (normalised === name || normalised.endsWith(`_${name}`)) {
      return true;
    }
  }
  return false;
}

function patchPaths(value) {
  if (typeof value !== 'string') {
    return [];
  }

  const lines = value.trimStart().split(/\r?\n/);
  if (lines[0] === '*** Begin Patch' || PATCH_FILE_HEADER.test(lines[0])) {
    return lines.flatMap((line) => {
      const header = line.match(PATCH_FILE_HEADER);
      return header ? [header[1]] : [];
    });
  }
  if (!/^(?:diff --git |--- )/.test(lines[0])) {
    return [];
  }

  const paths = [];
  let oldLines = 0;
  let newLines = 0;
  for (const line of lines) {
    const gitHeader = line.match(/^diff --git ("[^"]+"|a\/.+?) ("[^"]+"|b\/.+)$/);
    if (gitHeader) {
      paths.push(gitHeader[1], gitHeader[2]);
      oldLines = 0;
      newLines = 0;
      continue;
    }
    const hunk = line.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
    if (hunk) {
      oldLines = Number(hunk[1] ?? 1);
      newLines = Number(hunk[2] ?? 1);
      continue;
    }
    // Inside a unified hunk, deleted and added lines can look exactly like file headers.
    if (oldLines > 0 || newLines > 0) {
      if (line.startsWith(' ') || line.startsWith('-')) oldLines -= 1;
      if (line.startsWith(' ') || line.startsWith('+')) newLines -= 1;
      continue;
    }

    const header = line.match(/^(?:---|\+\+\+|(?:rename|copy) (?:from|to)) (.+)$/);
    if (header) {
      paths.push(header[1].split('\t', 1)[0]);
    }
  }
  return paths.map((file) => file.replace(/^"(.*)"$/, '$1'));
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
  const raw = payload.tool_input
    ?? payload.toolInput
    ?? payload.tool_args
    ?? payload.toolArgs
    ?? payload.toolCall?.args;
  if (typeof raw !== 'string' || !/^\s*[{["]/.test(raw)) {
    return raw;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.error('Local policy hook could not decode tool arguments; leaving validation to the tool');
    return undefined;
  }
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
  const file = `/${normalised}`.replace(/\/+/g, '/');
  return fragment.endsWith('/')
    ? `${file}/`.includes(`/${fragment}`)
    : file.endsWith(`/${fragment}`);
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

// Best-effort shell operands: keep quotes together and distinguish common text arguments from redirections.
function shellTargets(input) {
  const tokens = input.match(/#[^\n]*|(?:\\[^\n]|'[^']*'|"(?:\\.|[^"\\])*"|[^\s;|&<>()`'"\\])+|[<>]+|[;|&()`\n]/g) || [];
  const targets = [];
  let command = '';
  let redirect = '';
  let searchPattern = false;
  let nextSearchValue = '';

  for (const token of tokens) {
    if (token.startsWith('#')) continue;
    if (/^[;|&()`\n]$/.test(token)) {
      command = '';
      redirect = '';
      nextSearchValue = '';
      continue;
    }
    if (/^[<>]+$/.test(token)) {
      redirect = token;
      continue;
    }

    let word = token.replace(/'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)/g, (_match, single, double, escaped) => (
      single ?? double?.replace(/\\(["\\$`])/g, '$1') ?? escaped
    ));
    if (redirect) {
      if (redirect !== '<<') targets.push(word);
      redirect = '';
      continue;
    }
    if (!command) {
      if (/^[a-zA-Z_]\w*=/.test(word)) continue;
      command = path.posix.basename(word);
      searchPattern = SEARCH_COMMANDS.has(command);
      targets.push(word);
      continue;
    }
    if (command === 'echo' || command === 'printf') continue;

    if (SEARCH_COMMANDS.has(command)) {
      if (nextSearchValue) {
        const isText = nextSearchValue === 'text';
        nextSearchValue = '';
        if (isText) continue;
      } else if (['-e', '--regexp', '-f', '--file'].includes(word)) {
        searchPattern = false;
        nextSearchValue = word === '-e' || word === '--regexp' ? 'text' : 'path';
        continue;
      } else if (/^(?:-e.|--regexp=)/.test(word)) {
        searchPattern = false;
        continue;
      } else if (/^(?:-f.|--file=)/.test(word)) {
        searchPattern = false;
        word = word.replace(/^(?:-f|--file=)/, '');
      } else if (word === '-g' || word === '--glob' || word === '--iglob') {
        nextSearchValue = 'path';
        continue;
      } else if (command === 'rg' && word === '--files') {
        searchPattern = false;
        continue;
      } else if (searchPattern && !word.startsWith('-')) {
        searchPattern = false;
        continue;
      }
    }
    targets.push(word.match(/^--?[^=]+=(.*)$/)?.[1] ?? word);
  }
  return targets.flatMap((word) => expandBraces(word));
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
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return false;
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

function matchesString(value, predicate) {
  return Array.isArray(value)
    ? value.some((entry) => typeof entry === 'string' && predicate(entry))
    : typeof value === 'string' && predicate(value);
}

function hasSensitivePatch(value, rules) {
  const paths = patchPaths(value);
  if (paths.length === 0) {
    console.error('Local policy hook found no recognized file headers; leaving patch validation to the tool');
  }
  return paths.some((file) => isSensitiveToken(file, rules));
}

function hasSensitiveArguments(args, toolName, rules) {
  if (Array.isArray(args)) {
    return args.some((entry) => hasSensitiveArguments(entry, toolName, rules));
  }
  if (!args || typeof args !== 'object') {
    return false;
  }

  return Object.entries(args).some(([key, value]) => {
    const field = key.toLowerCase().replace(/[_-]/g, '');
    if (field === 'edits' || field === 'replacements') {
      return hasSensitiveArguments(value, toolName, rules);
    }
    if (field === 'patch') {
      return hasSensitivePatch(value, rules);
    }
    if (PATH_ARGUMENT_KEYS.has(field)
        || (TRANSFER_ARGUMENT_KEYS.has(field) && toolMatches(toolName, TRANSFER_TOOLS))) {
      return matchesString(value, (file) => isSensitiveToken(file, rules));
    }
    if ((!toolName || toolMatches(toolName, SHELL_TOOLS)) && (SHELL_ARGUMENT_KEYS.has(field) || field === 'script')) {
      return matchesString(value, (command) => shellTargets(command).some(
        (word) => isSensitiveToken(word, rules) || isSensitiveGlob(word, rules),
      ));
    }
    if (GLOB_ARGUMENT_KEYS.has(field) || (field === 'pattern' && toolMatches(toolName, GLOB_TOOLS))) {
      return matchesString(value, (glob) => expandBraces(glob).some(
        (word) => isSensitiveToken(word, rules) || isSensitiveGlob(word, rules),
      ));
    }
    return false;
  });
}

function evaluatePayload(payload, rules) {
  const name = payload.tool_name ?? payload.toolName ?? payload.toolCall?.name;
  const toolName = typeof name === 'string' ? name : '';
  const args = toolArguments(payload);
  const hasSensitiveFile = typeof args === 'string'
    ? (toolMatches(toolName, APPLY_PATCH_TOOLS) || /^(?:\*\*\* Begin Patch|diff --git |--- )/.test(args.trimStart()))
      && hasSensitivePatch(args, rules)
    : hasSensitiveArguments(args, toolName, rules);
  if (hasSensitiveFile) {
    return {
      blocked: true,
      reason: 'Blocked sensitive file access by local policy hook',
    };
  }

  return { blocked: false, reason: '' };
}

function evaluateInput(input) {
  let payload;
  try {
    payload = parsePayload(input);
  } catch {
    return {
      blocked: true,
      reason: 'Blocked invalid local policy hook input',
    };
  }
  let rules;
  try {
    rules = loadGuardrails();
  } catch {
    return {
      blocked: true,
      reason: 'Local policy hook could not load its guardrails configuration',
    };
  }
  return evaluatePayload(payload, rules);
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
