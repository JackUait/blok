import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockObserver } from '../../../../../src/components/modules/yjs/block-observer';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import type { YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';
import type { BlockChangeEvent } from '../../../../../src/components/modules/yjs/types';
import * as Y from 'yjs';

const page = (length: number): YjsOutputBlockData[] =>
  Array.from({ length }, (_, index) => ({ id: `b${index}`, type: 'paragraph', data: { text: `text ${index}`, align: 'left' } }));

describe('loading a page', () => {
  const serializer = new YBlockSerializer();
  const events: BlockChangeEvent[] = [];
  const state: { store: DocumentStore; observer: BlockObserver; undoManager: Y.UndoManager } = {
    store: new DocumentStore(serializer),
    observer: new BlockObserver(serializer),
    undoManager: new Y.UndoManager(new Y.Doc().getMap('unused')),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    events.length = 0;
    state.store = new DocumentStore(serializer);
    state.observer = new BlockObserver(serializer);
    state.undoManager = new Y.UndoManager(state.store.undoScope, { captureTimeout: 0, trackedOrigins: new Set([ 'local' ]) });
    state.observer.observe({ blocksMap: state.store.blocksMap, rootOrder: state.store.rootOrder }, state.undoManager);
    state.observer.onBlocksChanged((event) => events.push(event));
  });

  afterEach(() => {
    state.observer.destroy();
    state.undoManager.destroy();
    state.store.destroy();
    vi.restoreAllMocks();
  });

  it('copies no block data for a replay that a load never is', () => {
    const copies = vi.spyOn(serializer, 'yValueToPlain');

    state.store.fromJSON(page(200));

    expect(copies).toHaveBeenCalledTimes(0);
    expect(events).toEqual([
      expect.objectContaining({ type: 'batch-add', origin: 'load', blockIds: page(200).map(({ id }) => id) }),
    ]);
  });

  it('still hands an undo right after the load the data it restored', () => {
    state.store.fromJSON(page(3));
    state.store.removeBlock('b1');
    events.length = 0;

    state.undoManager.undo();

    expect(state.store.toJSON().map(({ data }) => data)).toEqual(page(3).map(({ data }) => data));
    expect(events).toContainEqual(expect.objectContaining({
      type: 'add',
      origin: 'undo',
      captures: [ expect.objectContaining({
        blockId: 'b1',
        scope: 'keys',
        changes: [
          expect.objectContaining({ path: [ 'text' ], after: 'text 1' }),
          expect.objectContaining({ path: [ 'align' ], after: 'left' }),
        ],
      }) ],
    }));
  });
});
