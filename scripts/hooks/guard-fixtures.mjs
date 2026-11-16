#!/usr/bin/env node
// PreToolUse guard: agents must never edit engine/fixtures/ (reference runs are
// ground truth; see .kiro/steering/simulation-contract.md rule 7).
//
// Reads the Kiro hook event JSON from STDIN. Exit codes:
//   2  the target path is under engine/fixtures/ (reason on STDERR, tool call blocked)
//   0  anything else, including empty or malformed STDIN (nothing to judge)

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEvent, readStdin } from './read-stdin.mjs';

const PATH_KEYS = ['path', 'file_path', 'filePath', 'target_file', 'targetFile', 'file', 'filename'];
const PATH_LIST_KEYS = ['paths', 'files', 'file_paths', 'filePaths'];

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixturesDir = path.join(projectRoot, 'engine', 'fixtures');

/** Collect every path-like string in the tool input (camelCase and snake_case variants). */
function targetPaths(event) {
  const input = event.tool_input ?? event.toolArgs ?? event.tool_args;
  if (input === null || typeof input !== 'object') return [];
  const found = [];
  for (const key of PATH_KEYS) {
    if (typeof input[key] === 'string') found.push(input[key]);
  }
  for (const key of PATH_LIST_KEYS) {
    if (Array.isArray(input[key])) {
      for (const item of input[key]) if (typeof item === 'string') found.push(item);
    }
  }
  return found.filter((p) => p.length > 0);
}

/** True when `target` is engine/fixtures or anything below it. */
function isUnderFixtures(target, baseDir) {
  // Treat backslashes as separators on every OS so a Windows-style path is caught on Linux too.
  const normalized = target.replace(/\\/g, '/');
  const resolved = path.resolve(baseDir, normalized);
  // Case-insensitive on purpose: Windows and default macOS volumes ignore case.
  const rel = path.relative(fixturesDir.toLowerCase(), resolved.toLowerCase());
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function main() {
  const event = parseEvent(await readStdin());
  if (event === null) return 0;

  const baseDir = typeof event.cwd === 'string' && event.cwd.length > 0 ? event.cwd : projectRoot;
  const blocked = targetPaths(event).filter((p) => isUnderFixtures(p, baseDir));
  if (blocked.length === 0) return 0;

  process.stderr.write(
    `BLOCKED: ${blocked.join(', ')} is under engine/fixtures/. ` +
      'Reference runs are ground truth and are never edited by agents (simulation contract, rule 7). ' +
      'A human must edit the fixture and explain why in the commit. ' +
      'If a regression test fails, fix the engine or tell the user the fixture may need a human update.\n',
  );
  return 2;
}

main().then(
  (code) => process.exit(code),
  () => process.exit(0),
);
