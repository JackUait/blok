import { afterEach, describe, expect, it, vi } from 'vitest';

import { YjsManager } from '../../../../../src/components/modules/yjs';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

/** A paste after a cut writes a block under the id of the one the cut removed. */

const paragraph = (id: string, text: string): { id: string; type: string; data: { text: string } } => ({ id, type: 'paragraph', data: { text } });

const managers: YjsManager[] = [];

const make = (): YjsManager => {
  const manager = new YjsManager({ config: {}, eventsDispatcher: { on: vi.fn(), off: vi.fn(), emit: vi.fn() } as unknown as YjsManager['eventsDispatcher'] });

  manager.state = {
    BlockManager: { currentBlock: undefined, getBlockById: vi.fn(), getBlockByChildNode: vi.fn(), flushMoveReplaySync: vi.fn(), blocks: [] },
    Caret: { setToBlock: vi.fn(), setToInput: vi.fn(), positions: { START: 'start', END: 'end', DEFAULT: 'default' } },
  } as unknown as BlokModules;
  manager.fromJSON([paragraph('a', 'First'), paragraph('b', 'Second')]);
  managers.push(manager);

  return manager;
};

const texts = (manager: YjsManager): string[] => manager.toJSON().map((block) => `${block.id}: ${JSON.stringify(block.data)}`);
const step = (manager: YjsManager, act: () => void): void => {
  manager.stopCapturing();
  act();
  manager.stopCapturing();
};

afterEach(() => {
  managers.splice(0).forEach((manager) => manager.destroy());
});

describe('undo of a delete whose id was used again', () => {
  it('brings the block back after the second one was undone and its redo dropped', () => {
    const manager = make();
    const was = texts(manager);

    step(manager, () => manager.removeBlock('a'));
    step(manager, () => manager.addBlock(paragraph('a', 'First'), 1));
    manager.undo();
    step(manager, () => manager.addBlock(paragraph('c', 'Other'), 1));
    manager.undo();
    expect(manager.canUndo()).toBe(true);
    manager.undo();

    expect(texts(manager)).toEqual(was);
  });

  it('leaves the block of a peer that has the id now', () => {
    const manager = make();
    const peer = new DocumentStore(new YBlockSerializer());

    step(manager, () => manager.removeBlock('a'));
    peer.applyRemoteUpdate(manager.encodeStateAsUpdate());
    peer.addBlock(paragraph('a', 'Of the peer'), 0);
    manager.applyRemoteUpdate(peer.encodeStateAsUpdate());
    const before = texts(manager);

    manager.undo();
    expect(texts(manager)).toEqual(before);
    peer.destroy();
  });
});
