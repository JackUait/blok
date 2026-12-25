import { describe, expect, it, vi } from 'vitest';

import type { Events } from '../../../types/api';
import { offBlockListChange, onBlockListChange } from '../../../src/tools/block-list-changes';

type Listener = (data: unknown) => void;

const createBus = (): { events: Events; listeners: Listener[]; emit: (type: string) => void } => {
  const listeners: Listener[] = [];
  const events = {
    emit: vi.fn(),
    on: (_name: string, listener: Listener): void => {
      listeners.push(listener);
    },
    off: (_name: string, listener: Listener): void => {
      listeners.splice(listeners.indexOf(listener), 1);
    },
  } as Events;

  return { events, listeners, emit: (type) => [...listeners].forEach((listener) => listener({ event: { type } })) };
};

describe('block list changes', () => {
  it('uses one listener for all tools of an editor', () => {
    const { events, listeners } = createBus();

    Array.from({ length: 5 }, () => vi.fn()).forEach((run) => onBlockListChange(events, run));

    expect(listeners).toHaveLength(1);
  });

  it('runs on an added and a removed block, in the order the tools came, and on nothing else', () => {
    const { events, emit } = createBus();
    const ran: string[] = [];

    onBlockListChange(events, () => ran.push('first'));
    onBlockListChange(events, () => ran.push('second'));

    emit('block-changed');
    emit('block-moved');
    expect(ran).toEqual([]);

    emit('block-added');
    emit('block-removed');
    expect(ran).toEqual(['first', 'second', 'first', 'second']);
  });

  it('ignores a payload of another shape', () => {
    const { events, listeners } = createBus();
    const run = vi.fn();

    onBlockListChange(events, run);
    [undefined, null, 'text', {}, { event: null }, { event: {} }].forEach((data) => listeners[0](data));

    expect(run).not.toHaveBeenCalled();
  });

  it('returns nothing to the bus, which would replace the payload for the next listener', () => {
    const { events, listeners } = createBus();

    onBlockListChange(events, () => 'a value');

    expect(listeners[0]({ event: { type: 'block-added' } })).toBeUndefined();
  });

  it('stops a tool that left, also one removed during the event, and drops the listener with the last one', () => {
    const { events, listeners, emit } = createBus();
    const second = vi.fn();
    const first = vi.fn(() => offBlockListChange(events, second));

    onBlockListChange(events, first);
    onBlockListChange(events, second);
    emit('block-removed');

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    offBlockListChange(events, first);
    expect(listeners).toHaveLength(0);
  });

  it('a tool added during the event waits for the next one', () => {
    const { events, emit } = createBus();
    const late = vi.fn();

    onBlockListChange(events, () => onBlockListChange(events, late));
    emit('block-added');
    expect(late).not.toHaveBeenCalled();
    emit('block-added');
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('keeps two editors apart', () => {
    const one = createBus();
    const other = createBus();
    const run = vi.fn();

    onBlockListChange(one.events, run);
    onBlockListChange(other.events, vi.fn());
    other.emit('block-added');

    expect(run).not.toHaveBeenCalled();
  });
});
