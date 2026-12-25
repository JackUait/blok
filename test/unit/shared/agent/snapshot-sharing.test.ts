import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyEdits } from '../../../../src/shared/agent/json-applier';
import { contentRevision } from '../../../../src/shared/agent/revision';
import { DocSnapshot } from '../../../../src/shared/agent/snapshot';

import type { Edit } from '../../../../types/agent';
import type { OutputData } from '../../../../types/data-formats/output-data';

const stamp = { actorId: 'ann', with: 'bot', at: 5 };

const doc = (): OutputData => ({
  zeta: { b: 1, a: [undefined, null] },
  time: 3,
  version: '1',
  title: 'T\u2028',
  icon: { type: 'emoji', value: '\u{1F4A1}' },
  cover: { type: 'gallery', id: 'g' },
  blocks: [
    { id: 'a', type: 'toggle', data: { text: [{ text: 'one "q"' }], 10: 'x', 2: 'y' }, content: ['b', 'c'], lastEditedAt: 1 },
    { id: 'b', type: 'paragraph', data: { text: [{ text: 'two' }] }, parent: 'a', tunes: { t: { z: 1, a: 2 } } },
    { id: 'c', type: 'paragraph', data: { text: [], missing: undefined }, parent: 'a' },
    { id: 'd', type: 'database-row', data: { anonymous: true }, content: ['e'] },
    { id: 'e', type: 'paragraph', data: {}, parent: 'd', createdBy: 'x' },
    { id: 'f', type: 'paragraph', data: { text: [{ text: 'last' }] } },
  ],
} as unknown as OutputData);

const deepFreeze = (value: unknown): void => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
};

const planned = { id: 'n', type: 'paragraph', data: { text: [] }, children: [{ id: 'n1', type: 'paragraph', data: {}, children: [] }] };

const EDITS: Record<string, Edit[]> = {
  insert: [{ op: 'insert', block: planned, parentId: 'a', afterId: 'b' }],
  'remove with children': [{ op: 'remove', id: 'a', withChildren: true }],
  'remove and lift children': [{ op: 'remove', id: 'a', withChildren: false }],
  move: [{ op: 'move', id: 'f', parentId: 'a', afterId: null }],
  'move into an anonymous answer': [{ op: 'move', id: 'a', parentId: 'd', afterId: 'e' }],
  setData: [{ op: 'setData', id: 'b', patch: { text: null, more: { deep: [1] } } }],
  setRichText: [{ op: 'setRichText', id: 'b', field: 'text', value: [{ text: 'new' }] }],
  setTunes: [{ op: 'setTunes', id: 'b', tunes: { t: null } }],
  replaceType: [{ op: 'replaceType', id: 'b', type: 'quote', data: { text: [] } }],
  setPageField: [{ op: 'setPageField', key: 'title', value: 'New' }],
  'clear the icon': [{ op: 'setPageField', key: 'icon', value: null }],
  'several on one block': [
    { op: 'setData', id: 'b', patch: { one: 1 } }, { op: 'setData', id: 'b', patch: { two: 2 } }, { op: 'move', id: 'b', parentId: null, afterId: 'f' },
  ],
};

describe('sharing between snapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('a clone shares every block it does not edit', () => {
    const source = DocSnapshot.fromOutput(doc());
    const draft = source.clone();

    applyEdits(draft, EDITS.setData, stamp);

    expect(draft.get('f')).toBe(source.get('f'));
    expect(draft.get('b')).not.toBe(source.get('b'));
  });

  it.each(Object.entries(EDITS))('%s on a clone leaves the source as it was, and the other way round', (_name, edits) => {
    const source = DocSnapshot.fromOutput(doc());
    const before = source.toOutput();
    const draft = source.clone();

    // A write into a shared block throws here instead of passing unseen.
    source.ids().forEach(id => deepFreeze(source.get(id)));
    applyEdits(draft, edits, stamp);
    expect(source.toOutput()).toEqual(before);

    const alone = DocSnapshot.fromOutput(doc());

    applyEdits(alone, edits, stamp);
    expect(draft.toOutput()).toEqual(alone.toOutput());

    const after = draft.toOutput();

    applyEdits(source, EDITS['several on one block'], stamp);
    expect(draft.toOutput()).toEqual(after);
  });

  it.each(Object.entries(EDITS))('the text and the revision follow %s', (_name, edits) => {
    const source = DocSnapshot.fromOutput(doc());

    expect(source.outputText()).toBe(JSON.stringify(source.toOutput()));
    expect(source.revision()).toBe(contentRevision(source.toOutput()));
    const draft = source.clone();

    // Twice: the second run edits blocks whose text is already kept.
    applyEdits(draft, edits, stamp);
    expect(draft.outputText()).toBe(JSON.stringify(draft.toOutput()));
    expect(draft.revision()).toBe(contentRevision(draft.toOutput()));
    applyEdits(draft, [{ op: 'setData', id: 'f', patch: { again: true } }], stamp);
    expect(draft.outputText()).toBe(JSON.stringify(draft.toOutput()));
    expect(draft.revision()).toBe(contentRevision(draft.toOutput()));
    expect(source.outputText()).toBe(JSON.stringify(source.toOutput()));
  });

  it('writes a document with no fields but its blocks', () => {
    const empty = DocSnapshot.fromOutput({ blocks: [] });

    expect(empty.outputText()).toBe('{"blocks":[]}');
    expect(empty.revision()).toBe(contentRevision({ blocks: [] }));
  });

  it('writes the text of an unchanged block once', () => {
    const source = DocSnapshot.fromOutput(doc());

    source.outputText();
    const write = vi.spyOn(JSON, 'stringify');
    const draft = source.clone();

    applyEdits(draft, EDITS.setRichText, stamp);
    draft.outputText();

    // The document's own fields and the one edited block.
    expect(write).toHaveBeenCalledTimes(2);
    write.mockRestore();
  });
});
