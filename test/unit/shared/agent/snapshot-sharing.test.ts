import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyEdits } from '../../../../src/shared/agent/json-applier';
import { canonicalJson, contentRevision, useHostSortKeys } from '../../../../src/shared/agent/revision';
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
  afterEach(() => {
  useHostSortKeys(() => undefined);
});

beforeEach(() => {
    vi.clearAllMocks();
  });

  it('after any writes, reads as the same document loaded again does', () => {
    const seed = { value: 7 };
    const random = (below: number): number => {
      seed.value = (seed.value * 48271) % 2147483647;

      return seed.value % below;
    };
    const long: OutputData = { blocks: Array.from({ length: 300 }, (_, index) => ({ id: `p${index}`, type: index % 50 === 0 ? 'toggle' : 'paragraph', data: { n: index } })) };
    const kept: Array<{ snapshot: DocSnapshot; text: string }> = [];
    const at = { current: DocSnapshot.fromOutput(long) };

    for (const step of Array.from({ length: 600 }, (_, index) => index)) {
      const draft = at.current.clone();
      const ids = draft.ids();
      const id = ids[random(ids.length)] ?? '';
      const parentId = random(3) === 0 ? ids[random(ids.length)] ?? null : null;
      const siblings = draft.childrenOf(parentId).filter(sibling => sibling !== id);
      const afterId = random(5) === 0 ? null : siblings[random(siblings.length || 1)] ?? null;
      const edits: Edit[] = [
        { op: 'insert', block: { ...planned, id: `n${step}`, children: random(2) === 0 ? [] : [{ id: `c${step}`, type: 'quote', data: {}, children: [] }] }, parentId, afterId },
        { op: 'setData', id, patch: { step } },
        { op: 'remove', id, withChildren: random(2) === 0 },
        ...(parentId !== id && (parentId === null || !draft.isUnder(parentId, id)) ? [{ op: 'move' as const, id, parentId, afterId }] : []),
      ];

      // Half the time the texts are kept before the write.
      if (random(2) === 0) {
        draft.outputText();
        draft.revision();
        draft.nesting();
        draft.types();
      }
      applyEdits(draft, [edits[random(edits.length)] ?? { op: 'setPageField', key: 'title', value: 'x' }], stamp);
      const again = DocSnapshot.fromOutput(draft.toOutput());

      expect(draft.readingOrder(null)).toEqual(again.readingOrder(null));
      expect(draft.outputText()).toBe(JSON.stringify(draft.toOutput()));
      expect(draft.outputText()).toBe(again.outputText());
      expect(draft.revision()).toBe(contentRevision(draft.toOutput()));
      expect(draft.nesting()).toBe(again.nesting());
      expect([...draft.types()].sort()).toEqual([...again.types()].sort());
      expect(new Set(draft.ids())).toEqual(new Set(again.ids()));
      const unlike = draft.ids().filter(other => draft.get(other) !== at.current.get(other));

      expect(draft.idsUnlike(at.current)).toEqual(unlike);
      if (step % 60 === 0) {
        kept.push({ snapshot: at.current, text: at.current.outputText() });
      }
      at.current = draft;
    }
    // A later write reaches no earlier snapshot.
    for (const { snapshot, text } of kept) {
      expect(JSON.stringify(snapshot.toOutput())).toBe(text);
    }
    // 600 steps, each compared in full: about 1 s alone, over 5 s on a busy CI machine.
  }, 30_000);

  it('reads and writes a document of more blocks than one call takes arguments', () => {
    const count = 150_000;
    const snapshot = DocSnapshot.fromOutput({ blocks: [
      { id: 'top', type: 'toggle', data: {} },
      ...Array.from({ length: count }, (_, index) => ({ id: `p${index}`, type: 'paragraph', data: {}, parent: 'top' })),
    ] });

    expect(snapshot.nesting()).toBe(4);
    const draft = snapshot.clone();

    applyEdits(draft, [{ op: 'insert', block: planned, parentId: 'top', afterId: 'p5' }, { op: 'remove', id: 'p9', withChildren: true }], stamp);

    expect(draft.readingOrder(null)).toHaveLength(count + 2);
    expect(draft.outputText()).toHaveLength(JSON.stringify(draft.toOutput()).length);
    expect(draft.idsUnlike(snapshot)).toEqual(['top', 'n', 'n1']);
  });

  it('does not look through the document for each block another copy already put in', () => {
    const source = DocSnapshot.fromOutput({ blocks: Array.from({ length: 640 }, (_, index) => ({ id: `b${index}`, type: 'paragraph', data: {} })) });

    source.readingOrder(null);
    const copies = [source.clone(), source.clone()];
    const looks = vi.spyOn(Array.prototype, 'includes');

    for (const copy of copies) {
      for (const index of Array.from({ length: 50 }).keys()) {
        copy.put({ id: `n${index}`, type: 'paragraph', data: {}, parent: null, content: [], rest: {} });
        copy.link(`n${index}`, null, `b${index * 12}`);
      }
    }
    const looked = looks.mock.calls.length;

    looks.mockRestore();
    expect(looked).toBeLessThan(10);
    expect(copies[1].readingOrder(null)).toEqual(copies[0].readingOrder(null));
    expect(copies[1].readingOrder(null)).toHaveLength(690);
  });

  it('keeps the order right over more copies and moves than one copy remembers', () => {
    const start = DocSnapshot.fromOutput({ blocks: Array.from({ length: 701 }, (_, index) => ({ id: `b${index}`, type: 'paragraph', data: {} })) });

    start.readingOrder(null);
    const last = Array.from({ length: 1500 }, (_, step) => step).reduce((from, step) => {
      const copy = step % 40 === 0 ? from.clone() : from;

      copy.unlink(`b${step * 7 % 701}`);
      copy.link(`b${step * 7 % 701}`, null, `b${(step * 7 + 91) % 701}`);
      if (step % 20 === 0) {
        expect(copy.readingOrder(null).map(place => place.id)).toEqual(copy.childrenOf(null));
      }

      return copy;
    }, start);

    expect(last.readingOrder(null)).toHaveLength(701);
    expect(start.readingOrder(null).map(place => place.id)).toEqual(start.childrenOf(null));
  });

  it('a clone and a write copy no more in a longer document', () => {
    const copied = (length: number): number => {
      const snapshot = DocSnapshot.fromOutput({ blocks: Array.from({ length }, (_, index) => ({ id: `p${index}`, type: 'paragraph', data: {} })) });

      snapshot.outputText();
      const set = vi.spyOn(Map.prototype, 'set');
      const draft = snapshot.clone();

      applyEdits(draft, [{ op: 'insert', block: planned, parentId: null, afterId: 'p5' }, { op: 'setData', id: 'p9', patch: { a: 1 } }], stamp);
      draft.outputText();
      const calls = set.mock.calls.length;

      set.mockRestore();

      return calls;
    };

    expect(copied(2000)).toBe(copied(200));
  });

  it('a clone shares every block it does not edit', () => {
    const source = DocSnapshot.fromOutput(doc());
    const draft = source.clone();

    applyEdits(draft, EDITS.setData, stamp);

    expect(draft.get('f')).toBe(source.get('f'));
    expect(draft.get('b')).not.toBe(source.get('b'));
  });

  it('an edited copy of a block shares the fields nothing wrote to', () => {
    const source = DocSnapshot.fromOutput(doc());
    const draft = source.clone();

    applyEdits(draft, [{ op: 'setData', id: 'a', patch: { more: [1] } }], stamp);

    expect(draft.get('a')?.data).not.toBe(source.get('a')?.data);
    expect(draft.get('a')?.data.text).toBe(source.get('a')?.data.text);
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

  it('writes only the text of the written blocks, once the others near them have one', () => {
    const count = 640;
    const source = DocSnapshot.fromOutput({ blocks: Array.from({ length: count }, (_, index) => ({ id: `p${index}`, type: 'paragraph', data: {} })) });
    const textsAfter = (snapshot: DocSnapshot, ids: number[]): { draft: DocSnapshot; texts: number } => {
      const draft = snapshot.clone();

      applyEdits(draft, ids.map(id => ({ op: 'setData', id: `p${id}`, patch: { at: id } })), stamp);
      const write = vi.spyOn(JSON, 'stringify');
      const text = draft.outputText();
      const texts = write.mock.calls.length;

      write.mockRestore();
      expect(text).toBe(JSON.stringify(draft.toOutput()));

      return { draft, texts };
    };
    const tenth = Array.from({ length: count / 10 }, (_, index) => index * 10);

    source.outputText();
    // The document's own fields, and a text for each block of the one run that has a write.
    const first = textsAfter(source, [5]);

    expect(first.texts).toBeLessThan(66);
    expect(textsAfter(first.draft, [5]).texts).toBe(2);
    const spread = textsAfter(first.draft, tenth);

    expect(textsAfter(spread.draft, tenth.map(id => id + 1)).texts).toBe(1 + tenth.length);
    // Every block written: a text for each run.
    expect(textsAfter(spread.draft, Array.from({ length: count }, (_, index) => index)).texts).toBe(1 + count / 64);
  });
});

describe('the same content of two snapshots', () => {
  const block = (id: string, text: string, parent?: string): OutputData['blocks'][number] =>
    ({ id, type: 'paragraph', data: { text }, ...(parent !== undefined && { parent }) });
  const page = (): DocSnapshot => DocSnapshot.fromOutput({ title: 'Page', blocks: [block('a', 'one'), block('b', 'two'), block('c', 'three', 'b')] });
  const write = (copy: DocSnapshot, id: string, text: string): void => {
    Object.assign(copy.edit(id)?.data ?? {}, { text });
  };
  const changes: Array<[string, boolean, (copy: DocSnapshot) => void]> = [
    ['nothing', true, () => undefined],
    ['the same text again', true, copy => write(copy, 'a', 'one')],
    ['another text', false, copy => write(copy, 'c', 'other')],
    ['another title', false, copy => Object.assign(copy, { title: 'Other' })],
    ['a block taken out', false, copy => copy.drop('a')],
    ['a block added', false, copy => {
      copy.put({ id: 'n', type: 'paragraph', data: {}, parent: null, content: [], rest: {} });
      copy.link('n', null, 'a');
    }],
    ['a block moved and put back', true, copy => {
      copy.unlink('a');
      copy.link('a', null, 'b');
      copy.unlink('a');
      copy.link('a', null, null);
    }],
    ['another order of the root', false, copy => {
      copy.unlink('a');
      copy.link('a', null, 'b');
    }],
    ['a block under another parent', false, copy => {
      copy.unlink('c');
      copy.link('c', 'a', null);
    }],
  ];

  it.each(changes)('is what their hashes say after %s', (_name, isSame, change) => {
    const before = page();
    const after = before.clone();

    change(after);

    expect(after.revision() === before.revision()).toBe(isSame);
    expect(after.hasContentOf(before)).toBe(isSame);
    expect(before.hasContentOf(after)).toBe(isSame);
  });

  it.each([['with', (text: string) => canonicalJson(JSON.parse(text))], ['without', () => undefined]] as const)('has no order of keys, %s a host that sorts them', (_name, sort: (text: string) => string | undefined) => {
    useHostSortKeys(sort);
    const before = DocSnapshot.fromOutput({ blocks: [{ id: 'a', type: 'header', data: { text: 'one', level: 1 } }] });
    const after = before.clone();

    Object.assign(after.edit('a') ?? {}, { data: { level: 1, text: 'one' } });
    expect(after.hasContentOf(before)).toBe(true);
    Object.assign(after.edit('a') ?? {}, { data: { level: 2, text: 'one' } });
    expect(after.hasContentOf(before)).toBe(false);
  });

  it('is found between two that share nothing', () => {
    const other = page();

    expect(page().hasContentOf(other)).toBe(true);
    write(other, 'a', 'other');
    expect(page().hasContentOf(other)).toBe(false);
  });
});
