import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clean } from '../../../src/components/utils/sanitizer';
import { PERSON_MENTION_ATTR, personMentionHtml } from '../../../src/shared/person-mention';
import { INLINE_TEXT_SANITIZE } from '../../../src/shared/inline-text-sanitize';
import { htmlToSegmentsDom } from '../../../src/components/utils/rich-text-dom';
import { htmlToSegmentsNode } from '../../../src/view/rich-text-node';
import { segmentsToHtml } from '../../../src/shared/rich-text/segments-to-html';
import { tableSanitize } from '../../../src/shared/tool-descriptions/sanitize/blocks';
import type { SanitizerConfig } from '../../../types';

describe('person mention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds the saved markup with the name after an "@"', () => {
    expect(personMentionHtml('u1', 'Ada Lovelace')).toBe(`<span ${PERSON_MENTION_ATTR}="u1">@Ada Lovelace</span>`);
  });

  it('escapes the id and the name', () => {
    expect(personMentionHtml('a"b', '<b>&')).toBe(`<span ${PERSON_MENTION_ATTR}="a&quot;b">@&lt;b&gt;&amp;</span>`);
  });

  it('saves the id and the shown text, and drops the painted parts', () => {
    const live = `hi <span ${PERSON_MENTION_ATTR}="u1" contenteditable="false" class="x" data-blok-mutation-free="true"><span class="y">@</span>Ada</span> b`;

    expect(clean(live, INLINE_TEXT_SANITIZE)).toBe(`hi ${personMentionHtml('u1', 'Ada')} b`);
  });

  it('puts the "@" back when the text lost it', () => {
    expect(clean(`<span ${PERSON_MENTION_ATTR}="u1">Ada</span>`, INLINE_TEXT_SANITIZE)).toBe(personMentionHtml('u1', 'Ada'));
  });

  it('unwraps a span with an empty id', () => {
    expect(clean(`<span ${PERSON_MENTION_ATTR}="">@Ada</span>`, INLINE_TEXT_SANITIZE)).toBe('@Ada');
  });

  it('survives in a table cell', () => {
    const content = tableSanitize().content as SanitizerConfig;

    expect(clean(personMentionHtml('u1', 'Ada'), content)).toBe(personMentionHtml('u1', 'Ada'));
  });

  it.each([['parse5', htmlToSegmentsNode], ['dom', htmlToSegmentsDom]] as const)('is one atomic segment that round-trips (%s)', (_name, read) => {
    const html = `cc ${personMentionHtml('u1', 'Ada')}!`;
    const segments = read(html);

    expect(segments).toEqual([
      { text: 'cc ' },
      { embed: { html: personMentionHtml('u1', 'Ada') } },
      { text: '!' },
    ]);
    expect(segmentsToHtml(segments)).toBe(html);
  });
});
