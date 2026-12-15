import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizeTableData } from '../../../../src/tools/table/table-operations';
import type { TableData } from '../../../../src/shared/table/types';

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('a table saved with the old preset color names', () => {
  it('loads its cell colors under today\'s names, so they still paint', () => {
    const saved = {
      withHeadings: false,
      content: [[{ blocks: [], color: 'var(--blok-color-pink-bg)', textColor: 'var(--blok-color-blue-text)' }]],
    } as unknown as TableData;

    const [[cell]] = normalizeTableData(saved, {}).content as unknown as Array<Array<{ color?: string; textColor?: string }>>;

    expect(cell.color).toBe('var(--blok-pink-fill-soft-overlay)');
    expect(cell.textColor).toBe('var(--blok-blue-text-soft)');
  });

  it('leaves a raw color and today\'s names as they are', () => {
    const saved = {
      content: [[{ blocks: [], color: '#fdebec', textColor: 'var(--blok-blue-text-soft)' }]],
    } as unknown as TableData;

    const [[cell]] = normalizeTableData(saved, {}).content as unknown as Array<Array<{ color?: string; textColor?: string }>>;

    expect(cell.color).toBe('#fdebec');
    expect(cell.textColor).toBe('var(--blok-blue-text-soft)');
  });
});
