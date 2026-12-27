import type { MarkSpec } from '../../../../../types/api';
import type { Block } from '../../../block';
import type { BlockToolAdapter } from '../../../tools/block';
import type { BlockColorData } from '../../../shared/block-color';
import { createSelector, DATA_ATTR } from '../../../constants';
import { asChangeBatch } from '../../../events/ChangeBatch';
import { lastUsedColor } from '../../../shared/last-used-color';
import { ownEditingHosts, reportOffPageEdits } from '../../../selection/cross-block-range';
import { runConvert } from '../../../utils/convert-refusal';
import { holdNoSelection } from '../../../utils/page-selection';
import { isBlockReadOnly } from '../../../utils/read-only-blocks';
import { selectionRoots } from '../../../utils/selection-roots';
import { isToolConvertable } from '../../../utils/tools';
import { isInsideTableCell, isRestrictedInTableCell } from '../../../../tools/table/table-restrictions';
import { CODE_TOOL_NAME, HEADER_TOOL_NAME, LIST_TOOL_NAME, TOGGLE_TOOL_NAME } from '../constants';

import { BlockEventComposer } from './__base';
import { getUserOS } from '../../../utils/browser';
import { isModKey } from '../../../utils/mod-key';
import { matchesShortcut } from '../../../utils/shortcut';

/** Where a turn-into key sends a block. */
export interface TurnIntoTarget {
  tool: string;
  data: Record<string, unknown>;
}

const PAGE_TOOL_NAME = 'page';

const BLOCK_HOLDER_SELECTOR = createSelector(DATA_ATTR.element);

/** The default block takes digit 0 ("Text"). */
const TEXT = Symbol('text');

/**
 * Cmd+Alt+digit (Win/Linux: Ctrl+Shift+digit), keyed by event.code.
 * Notion's map: 0 text, 1-3 H1-H3, 4 to-do, 5 bulleted, 6 numbered, 7 toggle, 8 code, 9 page.
 * TODO(selection-lab Q7): 4/5/6 keep Blok's H4-H6 until the user picks a map. Notion's
 * would be `{ tool: 'list', data: { style: 'checklist' | 'unordered' | 'ordered' } }`.
 */
const TURN_INTO_BY_CODE: Record<string, { tool: string | typeof TEXT; data: Record<string, unknown> }> = {
  Digit0: { tool: TEXT, data: {} },
  Digit1: { tool: HEADER_TOOL_NAME, data: { level: 1 } },
  Digit2: { tool: HEADER_TOOL_NAME, data: { level: 2 } },
  Digit3: { tool: HEADER_TOOL_NAME, data: { level: 3 } },
  Digit4: { tool: HEADER_TOOL_NAME, data: { level: 4 } },
  Digit5: { tool: HEADER_TOOL_NAME, data: { level: 5 } },
  Digit6: { tool: HEADER_TOOL_NAME, data: { level: 6 } },
  Digit7: { tool: TOGGLE_TOOL_NAME, data: {} },
  Digit8: { tool: CODE_TOOL_NAME, data: {} },
  // The page tool has no conversionConfig.import yet, so this key does nothing until it has one.
  Digit9: { tool: PAGE_TOOL_NAME, data: {} },
};

/**
 * Notion unwraps a callout on turn into (its child text takes the new kind, K34).
 * Blok has no unwrap yet, so a callout in the set makes the key do nothing.
 */
const UNWRAPS_ON_TURN_INTO = new Set(['callout']);

/**
 * The turn-into target for a digit key.
 * @param code - event.code of the digit
 * @param defaultBlock - the editor's default block tool, used for "Text"
 */
export const turnIntoTarget = (code: string, defaultBlock: string): TurnIntoTarget | undefined => {
  const entry = TURN_INTO_BY_CODE[code];

  if (entry === undefined) {
    return undefined;
  }

  return { tool: entry.tool === TEXT ? defaultBlock : entry.tool, data: { ...entry.data } };
};

/** A selected block, as the turn-into check sees it. */
export interface TurnIntoSource {
  name: string;
  tool: BlockToolAdapter | undefined;
  inTableCell: boolean;
}

/**
 * Notion's validator: the key runs only when EVERY selected block can turn.
 * A block turns when its tool exports text and the target imports it.
 * @param sources - the selected roots
 * @param targetName - the target tool's name
 * @param target - the target tool, if registered
 */
export const canTurnInto = (sources: TurnIntoSource[], targetName: string, target: BlockToolAdapter | undefined): boolean => {
  if (target === undefined || !isToolConvertable(target, 'import')) {
    return false;
  }

  return sources.every(({ name, tool, inTableCell }) => tool !== undefined
    && isToolConvertable(tool, 'export')
    && !UNWRAPS_ON_TURN_INTO.has(name)
    && !(inTableCell && isRestrictedInTableCell(targetName)));
};

/**
 * Whether a key press is the turn-into chord: Cmd+Alt (Mac) or Ctrl+Shift (Win/Linux).
 * @param event - the key press
 */
const isTurnIntoChord = (event: KeyboardEvent): boolean =>
  getUserOS().mac
    ? isModKey(event) && event.altKey
    : (event.metaKey && event.altKey) || (event.ctrlKey && event.shiftKey);

/**
 * The list toolbox's shortcuts: Cmd/Ctrl+Shift+5/6/7. On Win/Linux they share
 * the turn-into chord and win over H5/H6/toggle.
 */
const LIST_STYLE_BY_CODE: Record<string, string> = {
  Digit5: 'unordered',
  Digit6: 'ordered',
  Digit7: 'checklist',
};

/**
 * The one shortcut table for a caret and for a block selection, so a key means
 * the same thing in both on every platform.
 * TODO(selection-lab Q7): the list chord and the 4/5/6 entries above move together with the answer.
 * @param event - the key press
 * @param defaultBlock - the editor's default block tool, used for "Text"
 */
export const turnIntoShortcut = (event: KeyboardEvent, defaultBlock: string): TurnIntoTarget | undefined => {
  const style = isModKey(event) && event.shiftKey && !event.altKey ? LIST_STYLE_BY_CODE[event.code] : undefined;

  if (style !== undefined) {
    return { tool: LIST_TOOL_NAME, data: { style } };
  }

  return isTurnIntoChord(event) ? turnIntoTarget(event.code, defaultBlock) : undefined;
};

const textNodesWithText = (host: HTMLElement): Text[] => {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  while (walker.nextNode() !== null) {
    const node = walker.currentNode;

    if (node instanceof Text && node.data.length > 0) {
      nodes.push(node);
    }
  }

  return nodes;
};

const isMarkSpec = (value: unknown): value is MarkSpec =>
  typeof value === 'object' && value !== null && 'tag' in value && typeof value.tag === 'string';

const markSelector = (spec: MarkSpec): string => [spec.tag, ...(spec.aliasTags ?? [])].join(',');

const isMarked = (spec: MarkSpec, node: Node, host: HTMLElement): boolean => {
  const mark = node.parentElement?.closest(markSelector(spec));

  return mark !== null && mark !== undefined && mark !== host && host.contains(mark);
};

const unwrapMarks = (spec: MarkSpec, host: HTMLElement): void => {
  const marks = Array.from(host.querySelectorAll(markSelector(spec)));

  for (const mark of marks) {
    mark.replaceWith(...Array.from(mark.childNodes));
  }

  host.normalize();
};

/**
 * Notion's whole-block mark toggle: if every bit of text in every host has the
 * mark, remove it everywhere; otherwise wrap each host's whole text in it.
 * Works on the DOM only, so the window selection is left alone.
 * @param hosts - the editable elements of the selected blocks
 * @param spec - the mark
 * @returns true when the mark was added
 */
export const toggleWholeTextMark = (hosts: HTMLElement[], spec: MarkSpec): boolean => {
  const allMarked = hosts.every((host) => textNodesWithText(host).every((node) => isMarked(spec, node, host)));

  for (const host of hosts) {
    unwrapMarks(spec, host);

    if (allMarked || textNodesWithText(host).length === 0) {
      continue;
    }

    const wrapper = document.createElement(spec.tag);

    wrapper.append(...Array.from(host.childNodes));
    host.append(wrapper);
  }

  return !allMarked;
};

/**
 * The block's own editable text: not a nested child block's (a selected toggle
 * holds its children's holders), and not a native input.
 * @param block - a selected block
 */
const ownTextInputs = (block: Block): HTMLElement[] =>
  block.holder.isConnected
    ? block.inputs.filter((input) => input.isContentEditable && input.closest(BLOCK_HOLDER_SELECTOR) === block.holder)
    // `isContentEditable` speaks for elements on the page only.
    : ownEditingHosts(block);

/**
 * Format shortcuts on a block selection: turn into, Cmd+Shift+H and the mark
 * keys act on every selected block, as one undo step, and the blocks stay
 * selected (Notion). Each one runs only when every selected block can take it.
 */
export class SelectionFormat extends BlockEventComposer {
  /**
   * @param event - keydown
   * @returns true when the key was a format shortcut this handled
   */
  public handle(event: KeyboardEvent): boolean {
    const { BlockSelection, ReadOnly, DragManager } = this.Blok;

    // Every format chord holds Cmd or Ctrl; other keys skip the set walk below.
    if ((!event.metaKey && !event.ctrlKey) || !BlockSelection.anyBlockSelected || ReadOnly.isEnabled || DragManager.isDragging) {
      return false;
    }

    const roots = selectionRoots(BlockSelection.selectedBlocks);

    if (roots.length === 0 || roots.some((block) => isBlockReadOnly(block, (id) => this.Blok.BlockManager.getBlockById(id)))) {
      return false;
    }

    return this.handleTurnInto(event, roots) || this.handleHighlight(event, roots) || this.handleMark(event, roots);
  }

  private handleTurnInto(event: KeyboardEvent, roots: Block[]): boolean {
    const target = turnIntoShortcut(event, this.Blok.Tools.defaultTool.name);

    if (target === undefined) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    // A column list rides along unchanged, as in the block menu (blockSettings' everyRootTurns).
    const turning = roots.filter((block) => !block.tool.isLayout);

    if (turning.length > 0 && this.canTurnInto(turning, target.tool)) {
      void this.turnInto(turning, target);
    }

    return true;
  }

  private canTurnInto(roots: Block[], targetName: string): boolean {
    const { Tools } = this.Blok;
    const sources = roots.map((block) => ({ name: block.name, tool: Tools.blockTools.get(block.name), inTableCell: isInsideTableCell(block) }));

    return canTurnInto(sources, targetName, Tools.blockTools.get(targetName));
  }

  private async turnInto(roots: Block[], target: TurnIntoTarget): Promise<void> {
    const { BlockManager, BlockSelection, YjsManager } = this.Blok;
    const ids = roots.map((block) => block.id);

    // The converts await tool code; the hold keeps them in one undo step.
    YjsManager.holdCapture();

    // The blocks are selected again inside the hold: a selection read after the
    // converts would lay the whole changed page out before the frame does.
    await holdNoSelection(async () => {
      try {
        await runConvert(this.Blok.API.methods, () => asChangeBatch(this.Blok.API.methods.events, async () => {
          for (const block of roots) {
            if (!(await this.isAlready(block, target))) {
              await BlockManager.convert(block, target.tool, target.data, { skipSectionAdoption: roots.length > 1 });
            }
          }
        }));
      } finally {
        YjsManager.releaseCapture();
      }

      // Convert swaps in new Block objects; keep the set selected.
      for (const id of ids) {
        const block = BlockManager.getBlockById(id);

        if (block !== undefined && !block.selected) {
          BlockSelection.selectBlock(block);
        }
      }
    });
  }

  private async isAlready(block: Block, target: TurnIntoTarget): Promise<boolean> {
    if (block.name !== target.tool) {
      return false;
    }

    const data: Record<string, unknown> = await block.data;

    return Object.entries(target.data).every(([key, value]) => data[key] === value);
  }

  private handleHighlight(event: KeyboardEvent, roots: Block[]): boolean {
    const chord = isModKey(event) && event.shiftKey && !event.altKey && event.code === 'KeyH';

    if (!chord || !roots.every((block) => this.takesBlockColor(block))) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    void this.toggleColor(roots);

    return true;
  }

  private takesBlockColor(block: Block): boolean {
    const sanitize = this.Blok.Tools.blockTools.get(block.name)?.sanitizeConfig;

    return sanitize !== undefined && sanitize !== null && ('textColor' in sanitize || 'backgroundColor' in sanitize);
  }

  private async toggleColor(roots: Block[]): Promise<void> {
    const { BlockManager, BlockSelection, YjsManager } = this.Blok;
    const { field, name } = lastUsedColor();
    const other: keyof BlockColorData = field === 'textColor' ? 'backgroundColor' : 'textColor';
    const datas: Array<Record<string, unknown>> = await Promise.all(roots.map((block) => block.data));
    const allHaveIt = datas.every((data) => data[field] === name);
    const ids = roots.map((block) => block.id);

    // The updates await tool code; the hold keeps them in one undo step.
    YjsManager.holdCapture();

    try {
      // Notion keeps one block colour, so setting one clears the other kind.
      await Promise.all(roots.map((block) => allHaveIt
        ? BlockManager.update(block, {}, undefined, undefined, [field])
        : BlockManager.update(block, { [field]: name }, undefined, undefined, [other])));
    } finally {
      YjsManager.releaseCapture();
    }

    for (const id of ids) {
      const block = BlockManager.getBlockById(id);

      if (block !== undefined && !block.selected) {
        BlockSelection.selectBlock(block);
      }
    }
  }

  private handleMark(event: KeyboardEvent, roots: Block[]): boolean {
    const toolName = this.markToolFor(event, roots[0]);

    if (toolName === undefined) {
      return false;
    }

    const spec = this.markSpecOf(roots[0], toolName);
    const fits = spec !== undefined && roots.every((block) => block.tool.inlineTools.has(toolName) && ownTextInputs(block).length > 0);

    if (spec === undefined || !fits) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    const hosts = roots.flatMap(ownTextInputs);

    toggleWholeTextMark(hosts, spec);
    reportOffPageEdits(hosts);

    return true;
  }

  /**
   * The inline tool whose own shortcut is this key press and that declares a mark.
   * @param event - the key press
   * @param block - a selected block, whose inline tools are searched
   */
  private markToolFor(event: KeyboardEvent, block: Block): string | undefined {
    for (const [name, tool] of block.tool.inlineTools) {
      const shortcut = tool.shortcut;

      if (shortcut !== undefined && this.isExactShortcut(shortcut, event) && this.markSpecOf(block, name) !== undefined) {
        return name;
      }
    }

    return undefined;
  }

  private markSpecOf(block: Block, toolName: string): MarkSpec | undefined {
    const toolClass = block.tool.inlineTools.get(toolName)?.toolClass;
    const spec: unknown = toolClass === undefined ? undefined : Reflect.get(toolClass, 'markSpec');

    return isMarkSpec(spec) ? spec : undefined;
  }

  /**
   * Like matchesShortcut, but a modifier the shortcut does not name must be up,
   * so Cmd+Shift+B is not Cmd+B.
   * @param shortcut - e.g. 'CMD+SHIFT+S'
   * @param event - the key press
   */
  private isExactShortcut(shortcut: string, event: KeyboardEvent): boolean {
    const parts = shortcut.toUpperCase().split('+');
    const key = parts.at(-1);

    return key !== undefined
      && event.code === `Key${key}`
      && matchesShortcut(shortcut, event)
      && event.shiftKey === parts.includes('SHIFT')
      && event.altKey === (parts.includes('ALT') || parts.includes('OPTION'));
  }
}
