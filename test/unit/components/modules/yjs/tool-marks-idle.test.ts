/** The idle look for tool selection marks belongs to a living editor. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlocksRendered } from '../../../../../src/components/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import { YjsManager } from '../../../../../src/components/modules/yjs';
import { UndoHistory } from '../../../../../src/components/modules/yjs/undo-history';
import { EventsDispatcher } from '../../../../../src/components/utils/events';

const idle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 50);
});

const make = (): { manager: YjsManager; events: EventsDispatcher<BlokEventMap>; look: ReturnType<typeof vi.spyOn> } => {
  const events = new EventsDispatcher<BlokEventMap>();
  const look = vi.spyOn(UndoHistory.prototype, 'watchToolMarks').mockImplementation(() => undefined);

  return { manager: new YjsManager({ config: {}, eventsDispatcher: events }), events, look };
};

describe('the idle look for tool selection marks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs after the blocks are drawn', async () => {
    const { manager, events, look } = make();

    events.emit(BlocksRendered, { count: 1 });
    await idle();

    expect(look).toHaveBeenCalledTimes(1);
    manager.destroy();
  });

  it('does not run when the editor closed before the page was idle', async () => {
    const { manager, events, look } = make();

    events.emit(BlocksRendered, { count: 1 });
    manager.destroy();
    await idle();

    expect(look).not.toHaveBeenCalled();
  });

  it('does not run when the editor closed and still waits for a save', async () => {
    const { manager, events, look } = make();
    const release = manager.beginPendingBlockDataWrite();

    events.emit(BlocksRendered, { count: 1 });
    manager.destroy();
    await idle();

    expect(look).not.toHaveBeenCalled();
    release();
  });

  it('does not run for blocks drawn after the editor closed', async () => {
    const { manager, events, look } = make();

    manager.destroy();
    events.emit(BlocksRendered, { count: 1 });
    await idle();

    expect(look).not.toHaveBeenCalled();
  });
});
