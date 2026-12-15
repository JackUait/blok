// @vitest-environment node
import { describe, it, expect } from 'vitest';

import { blocksToHtml, blocksToMarkdown, blocksToPlainText } from '../../../src/view';
import { personMentionHtml } from '../../../src/shared/person-mention';
import type { OutputData } from '../../../types';

const data: OutputData = { blocks: [{ type: 'paragraph', data: { text: `Ask ${personMentionHtml('u1', 'Ada Lovelace')}` } }] };

describe('person mention export', () => {
  it('reads as "@" and the name in plain text and markdown, as Notion copies it', () => {
    expect(blocksToPlainText(data)).toBe('Ask @Ada Lovelace');
    expect(blocksToMarkdown(data).trim()).toBe('Ask @Ada Lovelace');
  });

  it('keeps the person span in HTML', () => {
    expect(blocksToHtml(data)).toContain(personMentionHtml('u1', 'Ada Lovelace'));
  });
});
