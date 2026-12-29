import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { htmlToBlocks } from '../../../src/view/html-to-blocks';
import { createImportIds } from '../../../src/shared/import-ids';

describe('ids of imported blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('differ between two HTML conversions made at the same moment', () => {
    const ids = [htmlToBlocks('<p>one</p>'), htmlToBlocks('<p>one</p>')].flatMap((blocks) => blocks.map(({ id }) => id));

    expect(new Set(ids).size).toBe(2);
  });

  it('have the shape the server fixtures blank, without the crypto API', () => {
    vi.stubGlobal('crypto', undefined);
    const nextId = createImportIds('md');

    expect(nextId()).toMatch(/^md-[a-z0-9]+-0$/);
    expect(nextId()).toMatch(/^md-[a-z0-9]+-1$/);
  });
});
