// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildDocumentModel } from '../../../src/view/document-model';

import type { OutputData } from '../../../types/data-formats/output-data';

const documentOf = (last: OutputData['blocks'][number]): OutputData => ({
  blocks: [
    ...Array.from({ length: 20 }, (_, index) => ({ id: `b${index}`, type: 'paragraph', data: { text: `Line ${index}` } })),
    last,
  ],
});

/** How many blocks the model filed under the block object itself, as only the tabs pass does. */
const filed = (doc: OutputData): number => {
  const set = vi.spyOn(Map.prototype, 'set');

  buildDocumentModel(doc);

  const count = set.mock.calls.filter(([key]: unknown[]) => typeof key === 'object' && key !== null && 'type' in key).length;

  set.mockRestore();

  return count;
};

describe('the cost of a document model', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('looks for each block\'s parent only when the document has tabs', () => {
    expect(filed(documentOf({ id: 'last', type: 'paragraph', data: { text: 'Last' } }))).toBe(0);
    expect(filed(documentOf({ id: 'last', type: 'tabs', data: {} }))).toBeGreaterThan(0);
  });
});
