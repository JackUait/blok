import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  runSelectionActions,
  shortcut,
  stepFromPivot,
  type SelectionAction,
  type SelectionKeyContext,
} from '../../../../../../src/components/modules/blockEvents/composers/selection-actions';
import { usePlatform } from '../../../../helpers/platform';

const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

const contextOf = (event: KeyboardEvent): SelectionKeyContext => ({ event, selected: [], roots: [] });

describe('selection-actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('shortcut', () => {
    it('matches the key with exactly the given modifiers', () => {
      const enter = shortcut('Enter');
      const modEnter = shortcut('Enter', { mod: true });

      expect(enter(key({ key: 'Enter' }))).toBe(true);
      expect(enter(key({ key: 'Enter', shiftKey: true }))).toBe(false);
      expect(enter(key({ key: 'Enter', metaKey: true }))).toBe(false);
      expect(modEnter(key({ key: 'Enter', metaKey: true }))).toBe(true);
      expect(modEnter(key({ key: 'Enter', ctrlKey: true }))).toBe(true);
      expect(modEnter(key({ key: 'Enter', metaKey: true, shiftKey: true }))).toBe(false);
    });

    it('on a Mac, Command is the modifier and a held Control matches nothing', () => {
      usePlatform('mac');

      expect(shortcut('Enter', { mod: true })(key({ key: 'Enter', metaKey: true }))).toBe(true);
      expect(shortcut('Enter', { mod: true })(key({ key: 'Enter', ctrlKey: true }))).toBe(false);
      expect(shortcut('Enter', { mod: true })(key({ key: 'Enter', ctrlKey: true, metaKey: true }))).toBe(false);
      expect(shortcut('Enter')(key({ key: 'Enter', ctrlKey: true }))).toBe(false);
    });

    it('takes a list of keys', () => {
      const remove = shortcut([ 'Backspace', 'Delete' ]);

      expect(remove(key({ key: 'Delete' }))).toBe(true);
      expect(remove(key({ key: 'x' }))).toBe(false);
    });
  });

  describe('runSelectionActions', () => {
    it('runs the first action whose key matches and whose checks pass', () => {
      const first = vi.fn();
      const second = vi.fn();
      const actions: SelectionAction[] = [
        { id: 'blocked', keys: shortcut('Enter'), checks: [ () => false ], run: first },
        { id: 'open', keys: shortcut('Enter'), run: second },
      ];
      const event = key({ key: 'Enter' });

      expect(runSelectionActions(actions, contextOf(event))?.id).toBe('open');
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it('does nothing for a key no action takes', () => {
      const event = key({ key: 'q' });

      expect(runSelectionActions([ { id: 'enter', keys: shortcut('Enter'), run: vi.fn() } ], contextOf(event))).toBeUndefined();
      expect(event.defaultPrevented).toBe(false);
    });

    it('tries the next action when one declines at run time', () => {
      const later = vi.fn();
      const actions: SelectionAction[] = [
        { id: 'declines', keys: shortcut('Enter'), run: () => false },
        { id: 'takes', keys: shortcut('Enter'), run: later },
      ];

      expect(runSelectionActions(actions, contextOf(key({ key: 'Enter' })))?.id).toBe('takes');
      expect(later).toHaveBeenCalledTimes(1);
    });

    it('leaves the default to actions that ride a later event', () => {
      const event = key({ key: 'c', metaKey: true });

      runSelectionActions([ { id: 'copy', keys: shortcut('c', { mod: true }), run: vi.fn(), keepDefault: true } ], contextOf(event));

      expect(event.defaultPrevented).toBe(false);
    });

    it('stops the key from reaching other handlers once handled', () => {
      const event = key({ key: 'Enter' });
      const stop = vi.spyOn(event, 'stopImmediatePropagation');

      runSelectionActions([ { id: 'enter', keys: shortcut('Enter'), run: vi.fn() } ], contextOf(event));

      expect(stop).toHaveBeenCalled();
    });
  });

  describe('stepFromPivot', () => {
    const blocks = [ 'p1', 'p2', 'hidden', 'p3', 'p4' ];
    const visible = (id: string): boolean => id !== 'hidden';

    it('steps from the pivot, not from the first selected block', () => {
      expect(stepFromPivot(blocks, 'p3', 1, visible)).toBe('p4');
    });

    it('skips blocks that do not show', () => {
      expect(stepFromPivot(blocks, 'p2', 1, visible)).toBe('p3');
      expect(stepFromPivot(blocks, 'p3', -1, visible)).toBe('p2');
    });

    it('stays on the pivot at the edge', () => {
      expect(stepFromPivot(blocks, 'p4', 1, visible)).toBe('p4');
      expect(stepFromPivot(blocks, 'p1', -1, visible)).toBe('p1');
    });
  });
});
