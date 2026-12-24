import { describe, expect, it } from 'vitest';

import {
  EMPTY_OUTPUT_DATA,
  equalsOutputData,
  isEmptyOutputData,
  normalizeOutputBlocks,
  normalizeOutputData,
  toRenderableData,
} from '../../../src/shared/output-data';

import type { OutputData } from '../../../types';

const doc = (blocks: OutputData['blocks']): OutputData => ({
  time: 1000,
  version: '1.0.0',
  blocks,
});

describe('equalsOutputData', () => {
  it('treats documents with identical blocks as equal regardless of time and version', () => {
    const a = { time: 1, version: '1.0.0', blocks: [{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }] };
    const b = { time: 2, version: '2.0.0', blocks: [{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }] };

    expect(equalsOutputData(a, b)).toBe(true);
  });

  it('detects differing block content', () => {
    const a = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }]);
    const b = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Changed' } }]);

    expect(equalsOutputData(a, b)).toBe(false);
  });

  it('detects differing block ids', () => {
    const a = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }]);
    const b = doc([{ id: 'b2', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(equalsOutputData(a, b)).toBe(false);
  });

  it('compares deeply nested block data structurally', () => {
    const a = doc([{ id: 't1', type: 'table', data: { content: [['a', 'b'], ['c', 'd']] } }]);
    const b = doc([{ id: 't1', type: 'table', data: { content: [['a', 'b'], ['c', 'd']] } }]);
    const c = doc([{ id: 't1', type: 'table', data: { content: [['a', 'b'], ['c', 'x']] } }]);

    expect(equalsOutputData(a, b)).toBe(true);
    expect(equalsOutputData(a, c)).toBe(false);
  });

  it('treats nullish documents and empty documents as equal', () => {
    expect(equalsOutputData(undefined, { blocks: [] })).toBe(true);
    expect(equalsOutputData(null, undefined)).toBe(true);
    expect(equalsOutputData({ blocks: [] }, null)).toBe(true);
  });

  it('does not equate a nullish document with real content', () => {
    expect(equalsOutputData(null, doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hi' } }]))).toBe(false);
  });

  it('ignores the id when one side lacks it (editor mints ids for id-less content)', () => {
    const origin = { blocks: [{ type: 'paragraph', data: { text: 'Hello' } }] };
    const saved = doc([{ id: 'minted-1', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(equalsOutputData(origin, saved)).toBe(true);
    expect(equalsOutputData(saved, origin)).toBe(true);
  });

  it('ignores nullish and empty-string ids the same way as missing ones', () => {
    const origin = { blocks: [{ id: null, type: 'paragraph', data: { text: 'Hello' } }] };
    const emptyId = { blocks: [{ id: '', type: 'paragraph', data: { text: 'Hello' } }] };
    const saved = doc([{ id: 'minted-1', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(equalsOutputData(origin, saved)).toBe(true);
    expect(equalsOutputData(emptyId, saved)).toBe(true);
  });

  it('still detects content differences when ids are absent', () => {
    const a = { blocks: [{ type: 'paragraph', data: { text: 'Hello' } }] };
    const b = doc([{ id: 'minted-1', type: 'paragraph', data: { text: 'Changed' } }]);

    expect(equalsOutputData(a, b)).toBe(false);
  });

  it('still detects differing block counts when ids are absent', () => {
    const a = { blocks: [{ type: 'paragraph', data: { text: 'Hello' } }] };
    const b = doc([
      { id: 'minted-1', type: 'paragraph', data: { text: 'Hello' } },
      { id: 'minted-2', type: 'paragraph', data: { text: 'More' } },
    ]);

    expect(equalsOutputData(a, b)).toBe(false);
  });

  it('treats the loose wire spellings of "absent" as absent (null parent/content/data)', () => {
    // A backend DTO passed in as-is must equal the document the editor saves
    // back, which omits root-level/childless hierarchy keys entirely.
    const dto = {
      blocks: [{ id: 'a1', type: 'paragraph', data: { text: 'Hello' }, parent: null, content: null }],
    };
    const saved = doc([{ id: 'a1', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(equalsOutputData(dto, saved)).toBe(true);
    expect(equalsOutputData(saved, dto)).toBe(true);
  });

  it('still detects a real parent reference against a root-level block', () => {
    const child = { blocks: [{ id: 'a1', type: 'paragraph', data: { text: 'Hello' }, parent: 'p1' }] };
    const root = doc([{ id: 'a1', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(equalsOutputData(child, root)).toBe(false);
  });

  describe('page fields', () => {
    it('detects a title change with the same blocks', () => {
      expect(equalsOutputData({ title: 'A', blocks: [] }, { title: 'B', blocks: [] })).toBe(false);
    });

    it('treats absent, empty and null titles as no title', () => {
      expect(equalsOutputData({ blocks: [] }, { title: '', blocks: [] })).toBe(true);
      expect(equalsOutputData({ title: null, blocks: [] }, { blocks: [] })).toBe(true);
      expect(equalsOutputData({ title: 'A', blocks: [] }, { blocks: [] })).toBe(false);
    });

    it('detects an icon change and treats absent and null icons as none', () => {
      const icon = { type: 'emoji' as const, value: '🚀' };

      expect(equalsOutputData({ icon, blocks: [] }, { icon: { type: 'emoji', value: '🐢' }, blocks: [] })).toBe(false);
      expect(equalsOutputData({ icon, blocks: [] }, { blocks: [] })).toBe(false);
      expect(equalsOutputData({ icon: null, blocks: [] }, { blocks: [] })).toBe(true);
    });

    it('detects a cover change and treats absent and null covers as none', () => {
      const cover = { type: 'gallery' as const, id: 'dusk' };

      expect(equalsOutputData({ cover, blocks: [] }, { cover: { id: 'dusk', type: 'gallery' }, blocks: [] })).toBe(true);
      expect(equalsOutputData({ cover, blocks: [] }, { cover: { type: 'gallery', id: 'dawn' }, blocks: [] })).toBe(false);
      expect(equalsOutputData({ cover, blocks: [] }, { blocks: [] })).toBe(false);
      expect(equalsOutputData({ cover: null, blocks: [] }, { blocks: [] })).toBe(true);
    });

    it('compares icons by structure, not key order', () => {
      expect(equalsOutputData(
        { icon: { type: 'emoji', value: '🚀' }, blocks: [] },
        { icon: { value: '🚀', type: 'emoji' }, blocks: [] }
      )).toBe(true);
    });
  });

  describe('edit metadata', () => {
    it('ignores lastEditedAt/lastEditedBy — a load is not an edit', () => {
      // A document persisted before edit metadata existed (or by a DTO that
      // strips it) must still equal its saved echo once the editor stamps it.
      const loaded = doc([{ id: 'a1', type: 'paragraph', data: { text: 'x' } }]);
      const saved = doc([
        { id: 'a1', type: 'paragraph', data: { text: 'x' }, lastEditedAt: 1712880000000, lastEditedBy: 'u1' },
      ]);

      expect(equalsOutputData(loaded, saved)).toBe(true);
      expect(equalsOutputData(saved, loaded)).toBe(true);
    });

    it('ignores a differing timestamp on both sides', () => {
      const a = doc([{ id: 'a1', type: 'paragraph', data: { text: 'x' }, lastEditedAt: 1 }]);
      const b = doc([{ id: 'a1', type: 'paragraph', data: { text: 'x' }, lastEditedAt: 2 }]);

      expect(equalsOutputData(a, b)).toBe(true);
    });

    it('still detects content changes when both sides carry edit metadata', () => {
      const a = doc([{ id: 'a1', type: 'paragraph', data: { text: 'x' }, lastEditedAt: 1 }]);
      const b = doc([{ id: 'a1', type: 'paragraph', data: { text: 'changed' }, lastEditedAt: 1 }]);

      expect(equalsOutputData(a, b)).toBe(false);
    });
  });

  describe('with { ignoreEmptyDefaultBlocks: true }', () => {
    const emptyPara = { id: 'p0', type: 'paragraph', data: { text: '' } };

    it('equates a pristine single empty paragraph with a truly empty document', () => {
      // A fresh editor always seeds one empty default paragraph; a saved baseline
      // may hold no blocks. For dirty-checking these must count as unchanged.
      expect(equalsOutputData(doc([emptyPara]), doc([]), { ignoreEmptyDefaultBlocks: true })).toBe(true);
      expect(equalsOutputData(doc([]), doc([emptyPara]), { ignoreEmptyDefaultBlocks: true })).toBe(true);
    });

    it('ignores trailing empty default blocks around real content', () => {
      const a = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hi' } }]);
      const b = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hi' } }, emptyPara]);

      expect(equalsOutputData(a, b, { ignoreEmptyDefaultBlocks: true })).toBe(true);
    });

    it('is opt-in: an empty default block still counts without the option', () => {
      expect(equalsOutputData(doc([emptyPara]), doc([]))).toBe(false);
    });

    it('still detects real content differences', () => {
      const a = doc([emptyPara, { id: 'b1', type: 'paragraph', data: { text: 'Hi' } }]);
      const b = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Bye' } }]);

      expect(equalsOutputData(a, b, { ignoreEmptyDefaultBlocks: true })).toBe(false);
    });

    it('does not drop empty NON-default blocks (a content-less divider is content)', () => {
      const withDivider = doc([{ id: 'd1', type: 'divider', data: {} }]);

      expect(equalsOutputData(withDivider, doc([]), { ignoreEmptyDefaultBlocks: true })).toBe(false);
    });
  });
});

describe('normalizeOutputBlocks', () => {
  it('coerces null data to an empty object and drops null/empty ids', () => {
    const normalized = normalizeOutputBlocks([
      { id: null, type: 'paragraph', data: null },
      { id: '', type: 'paragraph', data: { text: 'kept' } },
    ]);

    expect(normalized).toEqual([
      { type: 'paragraph', data: {} },
      { type: 'paragraph', data: { text: 'kept' } },
    ]);
    expect('id' in normalized[0]).toBe(false);
  });

  it('preserves valid ids, data and passthrough fields untouched', () => {
    const normalized = normalizeOutputBlocks([
      { id: 'b1', type: 'table', data: { content: [] }, parent: 'p1', tunes: { align: 'center' } },
    ]);

    expect(normalized).toEqual([
      { id: 'b1', type: 'table', data: { content: [] }, parent: 'p1', tunes: { align: 'center' } },
    ]);
  });

  it('drops nullish hierarchy fields the same way it drops a null id', () => {
    // Backend DTOs serialize absent `parent`/`content` as null; carried through
    // verbatim they crash the renderer (`[...null]`) and break round-trip equality.
    const normalized = normalizeOutputBlocks([
      { id: 'b1', type: 'paragraph', data: null, parent: null, content: null },
    ]);

    expect(normalized).toEqual([{ id: 'b1', type: 'paragraph', data: {} }]);
    expect('parent' in normalized[0]).toBe(false);
    expect('content' in normalized[0]).toBe(false);
  });

  it('drops an empty content array, matching what save() emits', () => {
    const normalized = normalizeOutputBlocks([
      { id: 'b1', type: 'paragraph', data: { text: 'x' }, content: [] },
    ]);

    expect('content' in normalized[0]).toBe(false);
  });

  it('keeps real parent/content references', () => {
    const normalized = normalizeOutputBlocks([
      { id: 'p1', type: 'callout', data: {}, content: ['c1'] },
      { id: 'c1', type: 'paragraph', data: { text: 'child' }, parent: 'p1' },
    ]);

    expect(normalized).toEqual([
      { id: 'p1', type: 'callout', data: {}, content: ['c1'] },
      { id: 'c1', type: 'paragraph', data: { text: 'child' }, parent: 'p1' },
    ]);
  });
});

describe('normalizeOutputData', () => {
  it('keeps the page title, icon and cover', () => {
    const page: OutputData = {
      title: 'T',
      icon: { type: 'emoji', value: '🚀' },
      cover: { type: 'gallery', id: 'dusk' },
      blocks: [],
    };

    expect(normalizeOutputData(page)).toEqual(page);
  });

  it('drops an empty title and null page fields', () => {
    expect(normalizeOutputData({ title: '', icon: null, cover: null, blocks: [] })).toEqual({ blocks: [] });
    expect(normalizeOutputData({ title: null, blocks: [] })).toEqual({ blocks: [] });
  });

  it('normalizes a whole loose document into the strict saved shape', () => {
    const normalized = normalizeOutputData({
      time: 123,
      version: '2.29.0',
      blocks: [
        { id: null, type: 'paragraph', data: null },
        { id: 'a1', type: 'header', data: { text: 'Title', level: 2 } },
      ],
    });

    expect(normalized).toEqual({
      time: 123,
      version: '2.29.0',
      blocks: [
        { type: 'paragraph', data: {} },
        { id: 'a1', type: 'header', data: { text: 'Title', level: 2 } },
      ],
    });
  });

  it('coerces a nullish document to an empty strict document', () => {
    expect(normalizeOutputData(null)).toEqual({ blocks: [] });
    expect(normalizeOutputData(undefined)).toEqual({ blocks: [] });
  });

  it('keeps the document id', () => {
    expect(normalizeOutputData({ id: 'doc-1', blocks: [] })).toEqual({ id: 'doc-1', blocks: [] });
  });

  it('drops a null or empty document id', () => {
    expect('id' in normalizeOutputData({ id: null, blocks: [] })).toBe(false);
    expect('id' in normalizeOutputData({ id: '', blocks: [] })).toBe(false);
  });

  it('strips null envelope fields (time/version) instead of carrying them through', () => {
    const normalized = normalizeOutputData({ time: null, version: null, blocks: [] });

    expect(normalized).toEqual({ blocks: [] });
    expect('time' in normalized).toBe(false);
    expect('version' in normalized).toBe(false);
  });

  it('preserves tunes/parent/content/indent that a hand-written mapper would drop', () => {
    const normalized = normalizeOutputData({
      blocks: [
        {
          id: 'b1',
          type: 'table',
          data: { content: [] },
          parent: 'p1',
          content: ['c1', 'c2'],
          indent: 2,
          tunes: { align: 'center' },
        },
      ],
    });

    expect(normalized.blocks[0]).toEqual({
      id: 'b1',
      type: 'table',
      data: { content: [] },
      parent: 'p1',
      content: ['c1', 'c2'],
      indent: 2,
      tunes: { align: 'center' },
    });
  });
});

describe('EMPTY_OUTPUT_DATA', () => {
  it('is a shareable empty document consumers can use instead of a `{ blocks: [] }` literal', () => {
    expect(EMPTY_OUTPUT_DATA).toEqual({ blocks: [] });
    expect(isEmptyOutputData(EMPTY_OUTPUT_DATA)).toBe(true);
    expect(equalsOutputData(EMPTY_OUTPUT_DATA, { blocks: [] })).toBe(true);
  });

  it('is deeply frozen so a shared reference can never be mutated', () => {
    expect(Object.isFrozen(EMPTY_OUTPUT_DATA)).toBe(true);
    expect(Object.isFrozen(EMPTY_OUTPUT_DATA.blocks)).toBe(true);
    expect(() => (EMPTY_OUTPUT_DATA.blocks as unknown[]).push({})).toThrow();
  });
});

describe('toRenderableData', () => {
  it('maps a controlled `null` (clear-to-empty) to an empty document render() accepts', () => {
    expect(toRenderableData(null)).toEqual({ blocks: [] });
  });

  it('passes a real document through untouched', () => {
    const document = doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }]);

    expect(toRenderableData(document)).toBe(document);
  });
});

describe('isEmptyOutputData', () => {
  it('treats nullish and blockless documents as empty', () => {
    expect(isEmptyOutputData(undefined)).toBe(true);
    expect(isEmptyOutputData(null)).toBe(true);
    expect(isEmptyOutputData({ blocks: [] })).toBe(true);
  });

  it('treats blank and whitespace-only text blocks as empty', () => {
    expect(isEmptyOutputData(doc([{ id: 'b1', type: 'paragraph', data: { text: '' } }]))).toBe(true);
    expect(isEmptyOutputData(doc([{ id: 'b1', type: 'paragraph', data: { text: '   ' } }]))).toBe(true);
  });

  it('ignores numeric and boolean metadata when judging emptiness', () => {
    // A header always carries `level`; a checklist item always carries `checked`.
    expect(isEmptyOutputData(doc([{ id: 'h1', type: 'header', data: { text: '', level: 2 } }]))).toBe(true);
    expect(isEmptyOutputData(doc([{ id: 'c1', type: 'checklist', data: { text: '', checked: true } }]))).toBe(true);
  });

  it('treats blocks with textual content as non-empty', () => {
    expect(isEmptyOutputData(doc([{ id: 'b1', type: 'paragraph', data: { text: 'Hello' } }]))).toBe(false);
  });

  it('treats non-empty arrays and nested structures as content', () => {
    expect(isEmptyOutputData(doc([{ id: 'l1', type: 'list', data: { items: [{ content: 'One' }] } }]))).toBe(false);
    expect(isEmptyOutputData(doc([{ id: 'l1', type: 'list', data: { items: [] } }]))).toBe(true);
  });

  it('treats a null-data block (loose wire shape) as empty', () => {
    const wireDoc = { blocks: [{ id: null, type: 'paragraph', data: null }] };

    expect(isEmptyOutputData(wireDoc)).toBe(true);
  });

  it('returns false as soon as any block carries content', () => {
    const mixed = doc([
      { id: 'b1', type: 'paragraph', data: { text: '' } },
      { id: 'b2', type: 'paragraph', data: { text: 'Something' } },
    ]);

    expect(isEmptyOutputData(mixed)).toBe(false);
  });
});

describe('createEmittedEchoWindow', () => {
  const para = (text: string, id?: string): OutputData['blocks'][number] =>
    ({ ...(id === undefined ? {} : { id }), type: 'paragraph', data: { text } });

  it('matches any recently recorded payload, not just the last one', async () => {
    const { createEmittedEchoWindow } = await import('../../../src/shared/output-data');
    const window = createEmittedEchoWindow();

    window.record(doc([para('A', 'b1')]));
    window.record(doc([para('AB', 'b1')]));

    // A stale server refetch echoes the FIRST save after a newer one replaced it.
    expect(window.matches({ blocks: [para('A', 'b1')] })).toBe(true);
    expect(window.matches({ blocks: [para('AB', 'b1')] })).toBe(true);
    expect(window.matches({ blocks: [para('external edit', 'b1')] })).toBe(false);
  });

  it('matches content-equal echoes whose envelope or ids were reshaped in transit', async () => {
    const { createEmittedEchoWindow } = await import('../../../src/shared/output-data');
    const window = createEmittedEchoWindow();

    window.record({ time: 1, version: '1.0.0', blocks: [para('A', 'minted-1')] });

    // Round-trip through a backend that strips ids and stamps its own time.
    expect(window.matches({ time: 99, blocks: [para('A')] })).toBe(true);
  });

  it('matches a segments payload refetched through JSON, and not one with other marks', async () => {
    const { createEmittedEchoWindow } = await import('../../../src/shared/output-data');
    const window = createEmittedEchoWindow();
    const block = (bold: boolean): OutputData['blocks'][number] =>
      ({ type: 'paragraph', data: { text: [{ text: 'a', marks: { bold } }, { text: ' b' }] } });

    window.record({ time: 1, blocks: [{ ...block(true), id: 'b1' }] });

    const refetched: OutputData = JSON.parse(JSON.stringify({ time: 2, blocks: [block(true)] })) as OutputData;

    expect(window.matches(refetched)).toBe(true);
    expect(window.matches({ blocks: [block(false)] })).toBe(false);
  });

  it('forgets everything on clear()', async () => {
    const { createEmittedEchoWindow } = await import('../../../src/shared/output-data');
    const window = createEmittedEchoWindow();

    window.record(doc([para('A', 'b1')]));
    window.clear();

    expect(window.matches(doc([para('A', 'b1')]))).toBe(false);
  });

  it('evicts the oldest payload once capacity is exceeded', async () => {
    const { createEmittedEchoWindow } = await import('../../../src/shared/output-data');
    const window = createEmittedEchoWindow(2);

    window.record(doc([para('one', 'b1')]));
    window.record(doc([para('two', 'b1')]));
    window.record(doc([para('three', 'b1')]));

    expect(window.matches(doc([para('one', 'b1')]))).toBe(false);
    expect(window.matches(doc([para('two', 'b1')]))).toBe(true);
    expect(window.matches(doc([para('three', 'b1')]))).toBe(true);
  });
});
