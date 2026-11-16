import { describe, expect, it } from 'vitest';
import { WORKSPACE_NAME } from './index.js';

describe('mcp workspace', () => {
  it('loads', () => {
    expect(WORKSPACE_NAME).toBe('mcp');
  });
});
