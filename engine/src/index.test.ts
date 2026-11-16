import { describe, expect, it } from 'vitest';
import { WORKSPACE_NAME } from './index.js';

describe('engine workspace', () => {
  it('loads', () => {
    expect(WORKSPACE_NAME).toBe('engine');
  });
});
