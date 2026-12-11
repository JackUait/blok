import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

/**
 * BlockAPI.moveChild moves a child by `delta` places among its siblings, as
 * one exact undo step, and never takes it out of its parent.
 */

interface ChildMover {
  moveChild: (childId: string, delta: number) => void;
}

const TOGGLE: OutputBlockData[] = [
  { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2', 'c3'] },
  P('c1', 'one', 'box'),
  P('c2', 'two', 'box'),
  P('c3', 'three', 'box'),
  P('out', 'outside'),
];

const childOrder = (saved: unknown[]): string[] =>
  ((saved as OutputBlockData[]).find(block => block.id === 'box')?.content ?? []);
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as OutputBlockData[]).find(block => block.id === id)?.parent;

describe('BlockAPI.moveChild', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  const move = (b: Booted, childId: string, delta: number) => (): void => {
    (b.editor.blocks.getById('box') as ChildMover).moveChild(childId, delta);
  };

  it.each([
    { name: 'down one', id: 'c1', delta: 1, order: ['c2', 'c1', 'c3'] },
    { name: 'down to the last slot', id: 'c1', delta: 2, order: ['c2', 'c3', 'c1'] },
    { name: 'past the end, clamped', id: 'c2', delta: 5, order: ['c1', 'c3', 'c2'] },
    { name: 'up one', id: 'c3', delta: -1, order: ['c1', 'c3', 'c2'] },
    { name: 'up to the first slot', id: 'c3', delta: -2, order: ['c3', 'c1', 'c2'] },
  ])('$name keeps the child in its parent and undoes exactly', async ({ id, delta, order }) => {
    booted = await bootExact(structuredClone(TOGGLE));
    const { after } = await expectExactUndo(booted, move(booted, id, delta));

    expect(childOrder(after.saved)).toEqual(order);
    expect(parentOf(after.saved, id)).toBe('box');
  });
});
