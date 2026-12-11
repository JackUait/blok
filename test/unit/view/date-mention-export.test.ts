// @vitest-environment node
import { describe, it, expect } from 'vitest';

import { blocksToHtml, blocksToMarkdown, blocksToPlainText } from '../../../src/view';
import { dateMentionHtml } from '../../../src/shared/date-mention';
import type { OutputData } from '../../../types';

const data: OutputData = { blocks: [{ type: 'paragraph', data: { text: `Due ${dateMentionHtml('2026-12-12')}` } }] };

describe('date mention export', () => {
  it('reads as its date in plain text and markdown', () => {
    expect(blocksToPlainText(data)).toBe('Due December 12, 2026');
    expect(blocksToMarkdown(data).trim()).toBe('Due December 12, 2026');
  });

  it('keeps the time element in HTML', () => {
    expect(blocksToHtml(data)).toContain(dateMentionHtml('2026-12-12'));
  });
});
