import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { API } from '@/types';
import { createChildWatch, type ContainerWatcher } from '../src/child-watch.js';

describe('the child watch of an editor', () => {
  const parents: Record<string, string | null> = {};
  const listeners = new Set<(payload: unknown) => void>();
  const getById = vi.fn((id: string) => (id in parents ? { id, parentId: parents[id] } : null));
  const api = {
    blocks: { getById },
    events: {
      on: (_name: string, listener: (payload: unknown) => void) => listeners.add(listener),
      off: (_name: string, listener: (payload: unknown) => void) => listeners.delete(listener),
    },
  } as unknown as API;
  const reads = vi.fn();
  const watcher = (id: string): ContainerWatcher & { onChange: Mock<() => void> } => ({
    get id() {
      reads();

      return id;
    },
    onChange: vi.fn<() => void>(),
  });
  const emit = (type: string, id: string, replaySource?: string): void =>
    listeners.forEach((listener) => listener({ event: { type, detail: { target: { id }, replaySource } } }));

  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    Object.keys(parents).forEach((id) => Reflect.deleteProperty(parents, id));
    Object.assign(parents, { box: null, item: 'box', deep: 'item', other: null, loose: null });
  });

  it('tells every container above a changed block, and no other', () => {
    const watch = createChildWatch();
    const [box, item, other] = [watcher('box'), watcher('item'), watcher('other')];

    [box, item, other].forEach((one) => watch.watch(api, one));
    emit('block-added', 'deep');

    expect(box.onChange).toHaveBeenCalledTimes(1);
    expect(item.onChange).toHaveBeenCalledTimes(1);
    expect(other.onChange).not.toHaveBeenCalled();
  });

  it('tells the container a block was moved out of or removed from', () => {
    const watch = createChildWatch();
    const box = watcher('box');

    watch.watch(api, box);
    watch.setHosted(box, ['loose', 'gone']);
    emit('block-moved', 'loose');
    emit('block-removed', 'gone');

    expect(box.onChange).toHaveBeenCalledTimes(2);
  });

  it('does no work for typing, but hears a replayed edit, which can move blocks', () => {
    const watch = createChildWatch();
    const box = watcher('box');

    watch.watch(api, box);
    watch.setHosted(box, ['item']);
    emit('block-changed', 'item');
    expect(getById).not.toHaveBeenCalled();
    expect(box.onChange).not.toHaveBeenCalled();
    emit('block-changed', 'item', 'history');

    expect(box.onChange).toHaveBeenCalledTimes(1);
  });

  it('tells the new container only, once the old one has let the block go', () => {
    const watch = createChildWatch();
    const [box, other] = [watcher('box'), watcher('other')];

    watch.watch(api, box);
    watch.watch(api, other);
    watch.setHosted(box, ['loose']);
    watch.setHosted(other, ['loose']);
    watch.setHosted(box, []);
    emit('block-moved', 'loose');

    expect(box.onChange).not.toHaveBeenCalled();
    expect(other.onChange).toHaveBeenCalledTimes(1);
  });

  it('never looks through all containers of a big page', () => {
    const watch = createChildWatch();
    const box = watcher('box');

    watch.watch(api, box);
    for (const n of Array(1000).keys()) {
      watch.watch(api, watcher(`c${n}`));
    }
    reads.mockClear();
    watch.refresh('box');
    emit('block-added', 'item');

    expect(box.onChange).toHaveBeenCalledTimes(2);
    expect(reads).not.toHaveBeenCalled();
  });

  it('forgets a container that stopped', () => {
    const watch = createChildWatch();
    const [box, other] = [watcher('box'), watcher('other')];

    watch.watch(api, other);
    const stop = watch.watch(api, box);

    watch.setHosted(box, ['loose']);
    stop();
    watch.refresh('box');
    emit('block-moved', 'loose');

    expect(box.onChange).not.toHaveBeenCalled();
  });

  it('listens once for all containers, and stops with the last one', () => {
    const watch = createChildWatch();
    const stops = [watcher('box'), watcher('other')].map((one) => watch.watch(api, one));

    expect(listeners.size).toBe(1);
    stops[0]();
    expect(listeners.size).toBe(1);
    stops[1]();
    expect(listeners.size).toBe(0);
  });

  it('ends on a parent loop', () => {
    const watch = createChildWatch();
    const box = watcher('box');

    parents.box = 'deep';
    watch.watch(api, box);

    expect(() => emit('block-moved', 'item')).not.toThrow();
    expect(box.onChange).toHaveBeenCalledTimes(1);
  });
});
