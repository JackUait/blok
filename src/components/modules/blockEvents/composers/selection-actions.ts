import type { Block } from '../../../block';
import { isModKey } from '../../../utils/mod-key';

/**
 * One ordered action table for keys on a block selection, like Notion's:
 * a key runs the first action whose shortcut matches and whose checks pass.
 * A key no action takes does nothing here.
 */

/** What an action sees. */
export interface SelectionKeyContext {
  readonly event: KeyboardEvent;
  /** Every selected block, in document order. */
  readonly selected: Block[];
  /** The top-most selected blocks: a selected parent covers its children (RULES K0). */
  readonly roots: Block[];
}

export interface SelectionAction {
  /** A name for tests and logs. */
  readonly id: string;
  /** Whether the key is this action's shortcut. */
  readonly keys: (event: KeyboardEvent) => boolean;
  /** Every check must pass, or the next action gets the key. */
  readonly checks?: ReadonlyArray<(context: SelectionKeyContext) => boolean>;
  /** Runs it. Returning false passes the key on to the next action. */
  readonly run: (context: SelectionKeyContext) => boolean | void;
  /** Leave the browser default on: copy and cut ride their own events, Space scrolls. */
  readonly keepDefault?: boolean | ((context: SelectionKeyContext) => boolean);
}

interface Modifiers {
  /** Cmd on macOS, Ctrl elsewhere. */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

/**
 * A key, or one of several, with exactly these modifiers.
 * @param keys - `event.key` values
 * @param modifiers - the modifiers that must be held; the rest must not be
 */
export const shortcut = (keys: string | string[], modifiers: Modifiers = {}) => {
  const list = typeof keys === 'string' ? [ keys ] : keys;

  return (event: KeyboardEvent): boolean => list.includes(event.key)
    && (modifiers.mod === true ? isModKey(event) : !event.metaKey && !event.ctrlKey)
    && event.shiftKey === (modifiers.shift === true)
    && event.altKey === (modifiers.alt === true);
};

/**
 * Runs the first action that takes the key.
 * @param actions - the table, in order
 * @param context - the key and the selection
 * @returns the action that ran, if any
 */
export const runSelectionActions = (actions: ReadonlyArray<SelectionAction>, context: SelectionKeyContext): SelectionAction | undefined => {
  const { event } = context;

  for (const action of actions) {
    if (!action.keys(event) || !(action.checks ?? []).every((check) => check(context))) {
      continue;
    }
    if (action.run(context) === false) {
      continue;
    }
    const keepDefault = typeof action.keepDefault === 'function' ? action.keepDefault(context) : action.keepDefault === true;

    if (!keepDefault) {
      event.preventDefault();
    }
    // The block's own keydown (navigation mode, a tool's Cmd+Enter) must not run it again.
    event.stopPropagation();
    event.stopImmediatePropagation();

    return action;
  }

  return undefined;
};

/**
 * The next block that shows, one step from the pivot in flat order, or the
 * pivot itself at the edge (RULES K12: at the page edges the selection stays).
 * @param order - every block, in flat document order
 * @param pivot - the selection's moving end
 * @param step - 1 for down, -1 for up
 * @param shows - whether a block can be selected (not inside a closed toggle)
 */
export const stepFromPivot = <T>(order: readonly T[], pivot: T, step: 1 | -1, shows: (block: T) => boolean): T => {
  const index = order.indexOf(pivot);
  const ahead = step > 0 ? order.slice(index + 1) : order.slice(0, Math.max(index, 0)).reverse();

  return ahead.find(shows) ?? pivot;
};
