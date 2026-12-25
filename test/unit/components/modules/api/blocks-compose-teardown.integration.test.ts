import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../../src/blok';
import type { Blocks, Events } from '../../../../../types/api';

const blocksApiOf = (editor: Blok): Blocks => (editor as unknown as { blocks: Blocks }).blocks;
const eventsApiOf = (editor: Blok | null): Events => (editor as unknown as { events: Events }).events;

const calls = vi.fn<(name: string, tool: number) => void>();
const onPing = vi.fn<() => void>();
const counter = { made: 0 };
const PING = 'probe-ping';

class PlainTool {
  public render(): HTMLElement {
    const root = document.createElement('div');

    root.textContent = 'plain';

    return root;
  }

  public save(): Record<string, unknown> {
    return {};
  }
}

/** Holds a document listener from its constructor on, as a framework root would. */
class HoldingTool {
  private readonly tool = ++counter.made;

  constructor() {
    document.addEventListener(PING, onPing);
    document.addEventListener(PING, this.onOwnPing);
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.textContent = 'held';

    return root;
  }

  public rendered(): void {
    calls('rendered', this.tool);
  }

  public save(): Record<string, unknown> {
    return { tool: this.tool };
  }

  public removed(): void {
    calls('removed', this.tool);
  }

  public destroy(): void {
    calls('destroy', this.tool);
    document.removeEventListener(PING, this.onOwnPing);
  }

  private readonly onOwnPing = (): void => calls('ping', this.tool);
}

const slow: { finish: (() => void) | null } = { finish: null };

class SlowSaveTool extends HoldingTool {
  /** Core waits for a promise, though the type names only the data. */
  public save(): Record<string, unknown> {
    return new Promise((resolve) => {
      slow.finish = (): void => resolve({ slow: true });
    }) as unknown as Record<string, unknown>;
  }
}

class ThrowingTool extends HoldingTool {
  public destroy(): void {
    super.destroy();
    throw new Error('teardown failed');
  }
}

const logged = (): string[] => calls.mock.calls.map(([name, tool]) => `${name} ${tool}`);
const frames = async (): Promise<void> => {
  for (const _frame of [1, 2, 3]) {
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
  }
};

describe('composeBlockData frees the block it reads', () => {
  const holder = document.createElement('div');
  const onChange = vi.fn();
  let editor: Blok | null = null;

  beforeEach(async () => {
    vi.clearAllMocks();
    counter.made = 0;
    slow.finish = null;
    document.body.appendChild(holder);
    editor = new Blok({
      holder,
      tools: { plain: PlainTool, holding: HoldingTool, slow: SlowSaveTool, throwing: ThrowingTool },
      data: { blocks: [ { id: 'p', type: 'plain', data: {} } ] },
      onChange,
    });
    await editor.isReady;
  });

  afterEach(() => {
    editor?.destroy();
    editor = null;
    holder.remove();
    document.removeEventListener(PING, onPing);
    vi.restoreAllMocks();
  });

  const api = (): Blocks => {
    if (editor === null) {
      throw new Error('no editor');
    }

    return blocksApiOf(editor);
  };

  it('runs rendered(), then destroy(), and reports no removal and no change', async () => {
    const onBlockChanged = vi.fn();

    // Not batched, unlike onChange.
    eventsApiOf(editor).on('block changed', onBlockChanged);

    await expect(api().composeBlockData('holding')).resolves.toEqual({ tool: 1 });
    await frames();
    document.dispatchEvent(new Event(PING));

    expect(logged()).toEqual([ 'rendered 1', 'destroy 1' ]);
    expect(api().getBlocksCount()).toBe(1);
    expect(onBlockChanged).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    // Proof that a change would have been seen by now.
    api().insert('plain');
    await frames();
    expect(onBlockChanged).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
  });

  it('frees every block of calls made together', async () => {
    const data = await Promise.all([1, 2, 3].map(() => api().composeBlockData('holding')));

    await frames();

    expect(data).toEqual([ { tool: 1 }, { tool: 2 }, { tool: 3 } ]);
    expect(logged().sort()).toEqual([ 'destroy 1', 'destroy 2', 'destroy 3', 'rendered 1', 'rendered 2', 'rendered 3' ]);
  });

  it('waits for a slow save()', async () => {
    const data = api().composeBlockData('slow');

    await frames();
    expect(logged()).toEqual([ 'rendered 1' ]);

    slow.finish?.();
    await expect(data).resolves.toEqual({ slow: true });
    await frames();
    expect(logged()).toEqual([ 'rendered 1', 'destroy 1' ]);
  });

  it('frees a waiting block once when the editor goes away first', async () => {
    void api().composeBlockData('holding');
    void api().composeBlockData('slow');
    editor?.destroy();
    editor = null;

    expect(logged()).toEqual([ 'destroy 1', 'destroy 2' ]);
    slow.finish?.();
    await frames();
    expect(logged()).toEqual([ 'destroy 1', 'destroy 2' ]);
  });

  it('still gives the data when the tool throws in destroy()', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(api().composeBlockData('throwing')).resolves.toEqual({ tool: 1 });
    await frames();

    expect(logged()).toEqual([ 'rendered 1', 'destroy 1' ]);
    expect(warn).toHaveBeenCalled();
  });
});
