import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, 'guard-fixtures.mjs');
const root = path.resolve(here, '..', '..');

function run(stdin: string) {
  const result = spawnSync(process.execPath, [script], { input: stdin, encoding: 'utf8', cwd: root });
  return { code: result.status, stderr: result.stderr };
}

function write(toolInput: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: 'fs_write',
    tool_input: toolInput,
    ...extra,
  });
}

describe('guard-fixtures', () => {
  it.each([
    ['relative path', 'engine/fixtures/baseline.json'],
    ['Windows separators', 'engine\\fixtures\\baseline.json'],
    ['dot-segment path', 'engine/src/../fixtures/baseline.json'],
    ['absolute path', path.join(root, 'engine', 'fixtures', 'baseline.json')],
    ['mixed case', 'Engine/Fixtures/baseline.json'],
    ['the directory itself', 'engine/fixtures'],
  ])('blocks %s with exit 2 and a reason on stderr', (_label, target) => {
    const { code, stderr } = run(write({ path: target }));
    expect(code).toBe(2);
    expect(stderr).toContain('engine/fixtures');
  });

  it('blocks other path field names and path lists', () => {
    expect(run(write({ file_path: 'engine/fixtures/a.json' })).code).toBe(2);
    expect(run(write({ paths: ['engine/src/a.ts', 'engine/fixtures/a.json'] })).code).toBe(2);
  });

  it('resolves relative paths against the event cwd', () => {
    const cwd = path.join(root, 'engine');
    expect(run(write({ path: 'fixtures/a.json' }, { cwd })).code).toBe(2);
  });

  it.each([
    'engine/src/index.ts',
    'engine/models/delivery.dyn',
    'engine/fixtures-notes/readme.md',
    'engine/src/fixtures/helper.ts',
    'docs/engine/fixtures/a.md',
    'README.md',
  ])('allows %s', (target) => {
    expect(run(write({ path: target })).code).toBe(0);
  });

  it.each([
    ['empty STDIN', ''],
    ['not JSON', 'not json {'],
    ['truncated JSON', '{"tool_input":{"path":"engine/fix'],
    ['JSON array', '[]'],
    ['JSON null', 'null'],
    ['missing tool_input', '{"hook_event_name":"PreToolUse"}'],
    ['empty tool_input', write({})],
    ['non-string path', write({ path: 42 })],
  ])('exits 0 on %s', (_label, stdin) => {
    expect(run(stdin).code).toBe(0);
  });
});
