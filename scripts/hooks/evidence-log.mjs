#!/usr/bin/env node
// Stop hook: append one line per agent turn to docs/kiro/log.md:
//   - <ISO date> · <surface> · session <id> · <n> files changed
//
// Never fails the session: every error is swallowed and the exit code is always 0.
//
// surface: Kiro IDE hook processes carry VSCODE_IPC_HOOK / VSCODE_PID and the CLI's do not,
//   so the environment decides between "IDE" and "CLI". A `surface` field in the event wins.
// files changed: number of paths `git status --porcelain` reports (excluding the log itself).
//   Counts the working tree, not only this session's edits. "?" when git is unavailable.
// A line identical to the last one in the log is skipped, so idle turns do not add noise.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEvent, readStdin } from './read-stdin.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const logRel = 'docs/kiro/log.md';
const logPath = path.join(projectRoot, 'docs', 'kiro', 'log.md');

function surfaceOf(event) {
  for (const key of ['surface', 'client']) {
    if (typeof event?.[key] === 'string' && event[key].trim() !== '') return event[key].trim();
  }
  return process.env.VSCODE_IPC_HOOK || process.env.VSCODE_PID ? 'IDE' : 'CLI';
}

function sessionOf(event) {
  for (const key of ['session_id', 'sessionId']) {
    if (typeof event?.[key] === 'string' && event[key].trim() !== '') return event[key].trim();
  }
  return 'unknown';
}

function changedFiles() {
  try {
    const out = execFileSync('git', ['status', '--porcelain', '-uall'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line !== '' && !line.endsWith(logRel)).length;
  } catch {
    return '?';
  }
}

async function main() {
  const event = parseEvent(await readStdin()) ?? {};
  const date = new Date().toISOString().slice(0, 10);
  const line = `- ${date} · ${surfaceOf(event)} · session ${sessionOf(event)} · ${changedFiles()} files changed`;

  let existing = '';
  try {
    existing = fs.readFileSync(logPath, 'utf8');
  } catch {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
  }
  const lines = existing.split('\n').filter((l) => l.trim() !== '');
  if (lines[lines.length - 1] === line) return;

  const prefix = existing === '' || existing.endsWith('\n') ? '' : '\n';
  fs.appendFileSync(logPath, `${prefix}${line}\n`, 'utf8');
}

main().then(
  () => process.exit(0),
  () => process.exit(0),
);
