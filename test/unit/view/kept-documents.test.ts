import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DocSnapshot } from '../../../src/shared/agent/snapshot';
import type { DocumentState } from '../../../src/view/kept-documents';

const documentOf = (text: string): DocSnapshot =>
  DocSnapshot.fromOutput({ blocks: [{ id: 'p', type: 'paragraph', data: { text } }] });

const stateOf = (text: string, extra: Partial<DocumentState> = {}): DocumentState => ({
  document: documentOf(text), past: [], future: [], lost: false, hostHasText: true, linksAsSent: false, ...extra,
});

describe('documents a server engine keeps', () => {
  const load = () => import('../../../src/view/kept-documents');
  let kept: Awaited<ReturnType<typeof load>>;

  beforeEach(async () => {
    vi.resetModules();
    kept = await load();
  });

  it('gives a state back under its key only', () => {
    const state = stateOf('one');

    kept.keepDocument('a', state);

    expect(kept.keptDocument('a')?.document).toBe(state.document);
    expect(kept.keptDocument('b')).toBeUndefined();
  });

  it('drops the state used longest ago once it keeps too many', () => {
    const keys = Array.from({ length: kept.KEPT_DOCUMENT_LIMITS.states }, (_, index) => `k${index}`);

    keys.forEach(key => kept.keepDocument(key, stateOf(key)));
    kept.keptDocument('k0');
    kept.keepDocument('new', stateOf('new'));

    expect(kept.keptDocument('k0')).toBeDefined();
    expect(kept.keptDocument('k1')).toBeUndefined();
    expect(kept.keptDocument('new')).toBeDefined();
  });

  it('keeps one document of any size, and drops the others to make room for it', () => {
    kept.keepDocument('small', stateOf('small'));
    kept.keepDocument('big', stateOf('x'.repeat(kept.KEPT_DOCUMENT_LIMITS.size + 1)));

    expect(kept.keptDocument('small')).toBeUndefined();
    expect(kept.keptDocument('big')).toBeDefined();
  });

  it('keeps the state before a write until the host asks for the one after it', () => {
    kept.keepDocument('before', stateOf('one'));
    kept.keepDocument('after', stateOf('two', { madeFrom: 'before' }));

    // The save was refused, so the host still names the state before.
    expect(kept.keptDocument('before')).toBeDefined();
    expect(kept.keptDocument('after')).toBeDefined();
    expect(kept.keptDocument('before')).toBeUndefined();
  });

  it('names each step by what the host held before the call', () => {
    const [first, second, undone, written] = ['1', '2', '3', '4'].map(documentOf);
    const before = stateOf('', { document: second, past: ['other', first], future: [undone] });

    expect(kept.nameSteps(before, { past: ['other', first, second], future: [], lost: false }))
      .toEqual({ past: ['other', { past: 1 }, 'before'], future: [] });
    expect(kept.nameSteps(before, { past: ['other'], future: [undone, second], lost: true }))
      .toEqual({ past: ['other'], future: [{ future: 0 }, 'before'], lost: true });
    expect(() => kept.nameSteps(before, { past: [written], future: [], lost: false })).toThrow('no document the host had');
  });

  it('adds an "other" step to a state it keeps', () => {
    const state = stateOf('one', { past: [documentOf('zero')] });

    kept.keepDocument('a', state);

    expect(kept.withOtherStep('a', 'b')).toMatchObject({ document: state.document, past: [state.past[0], 'other'] });
    expect(kept.keptDocument('b')?.past).toHaveLength(2);
    expect(kept.withOtherStep('missing', 'c')).toBeUndefined();
    expect(kept.keptDocument('c')).toBeUndefined();
  });
});
