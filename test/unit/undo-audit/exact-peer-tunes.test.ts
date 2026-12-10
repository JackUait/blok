import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ALL_TOOLS, bootExact, settle, P, type Booted } from './helpers/exactness';

/** A host block tune that stores data. */
class MarkTune {
  public static isTune = true;
  private data: { on: boolean };

  constructor({ data }: { data?: { on: boolean } }) {
    this.data = data ?? { on: false };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): { on: boolean } {
    return this.data;
  }
}

const CONFIG = { tools: { ...ALL_TOOLS, mark: MarkTune }, tunes: ['mark'] };

interface Peer {
  yjs: {
    encodeStateAsUpdate: () => Uint8Array;
    applyRemoteUpdate: (update: Uint8Array) => void;
    onDocUpdate: (fn: (update: Uint8Array, origin: unknown) => void) => () => void;
  };
}

const yjsOf = (b: Booted): Peer['yjs'] => b.editor.module.yjsManager as unknown as Peer['yjs'];

describe('a block with tunes reaches a peer with its tunes', () => {
  const booted: Booted[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const b of booted.splice(0)) {
      await b.destroy();
    }
    vi.restoreAllMocks();
  });

  it('keeps the tune value a peer inserted', async () => {
    const a = await bootExact([P('a', 'one')], CONFIG);
    const b = await bootExact([], CONFIG);

    booted.push(a, b);
    yjsOf(b).applyRemoteUpdate(yjsOf(a).encodeStateAsUpdate());
    yjsOf(a).onDocUpdate(update => yjsOf(b).applyRemoteUpdate(update));
    await settle();

    (a.editor.blocks as unknown as { insertAt: (...args: unknown[]) => unknown })
      .insertAt('paragraph', { text: 'tuned' }, { parentId: null, position: 'end', id: 'n1', tunes: { mark: { on: true } } });
    await settle();

    const atPeer = (await b.editor.save()).blocks.find(block => block.id === 'n1');

    expect(atPeer?.tunes).toEqual({ mark: { on: true } });
  });
});
