import { describe, expect, it } from 'vitest';
import { WORKSPACE_NAME } from './index.js';

describe('ingest workspace', () => {
  it('loads', () => {
    expect(WORKSPACE_NAME).toBe('ingest');
  });
});
