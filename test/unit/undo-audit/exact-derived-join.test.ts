import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

/**
 * A write a tool works out from a block's own data (derivedFrom) joins the
 * undo step that wrote that data, so undoing the step takes it back too.
 */

type Api = {
  update: (id: string, data: Record<string, unknown>) => Promise<unknown>;
  transactWithoutCapture: (fn: () => void, options: { derivedFrom: string; from: string[] }) => void;
};

describe('a derived write joins the step that wrote its source', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  const derive = (b: Booted, sourceEdit: Record<string, unknown>, from: string) => async (): Promise<void> => {
    const api = b.editor.blocks as unknown as Api;

    await api.update('a', sourceEdit);
    // Close the step, so only derivedFrom can join the derived write to it.
    b.editor.module.yjsManager.stopCapturing();
    api.transactWithoutCapture(() => {
      void api.update('a', { textColor: 'red' });
    }, { derivedFrom: 'a', from: [from] });
  };

  it('from a rich text key edited in place', async () => {
    booted = await bootExact([P('a', 'one'), P('out', 'outside')]);
    const { after } = await expectExactUndo(booted, derive(booted, { text: 'x' }, 'text'));

    expect(after.saved[0]).toEqual(expect.objectContaining({ data: { text: [{ text: 'x' }], textColor: 'red' } }));
  });

  it('from a plain key', async () => {
    booted = await bootExact([P('a', 'one'), P('out', 'outside')]);
    const { after } = await expectExactUndo(booted, derive(booted, { backgroundColor: 'blue' }, 'backgroundColor'));

    expect(after.saved[0]).toEqual(expect.objectContaining({ data: { text: [{ text: 'one' }], textColor: 'red', backgroundColor: 'blue' } }));
  });
});
