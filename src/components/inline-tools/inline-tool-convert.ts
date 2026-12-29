import { BUILT_IN_INLINE_DESCRIPTIONS } from '../../shared/tool-descriptions/inline';
import type { InlineTool, API } from '../../../types';
import type { Blocks, Selection, Tools, Caret, I18n, Notifier } from '../../../types/api';
import type { MenuConfig } from '../../../types/tools';
import { SelectionUtils } from '../selection/index';
import { hostsOfRange, shareOfHost } from '../selection/cross-block-range';
import type { BlockToolAdapter } from '../tools/block';
import { capitalize, isMobileScreen } from '../utils';
import { getCaretOffset } from '../utils/caret/selection';
import { getConvertibleToolsForBlock } from '../utils/blocks';
import { buildConvertMenuEntries, buildConvertMenuItems, type ConvertMenuI18n } from '../utils/convert-menu';
import { menuWidthPx } from '../utils/popover/menu-width';
import { runConvert } from '../utils/convert-refusal';
import { columnsToolFor, turnIntoColumns } from '../../tools/column-drop';
import { pageToolFor, turnIntoPage } from '../../tools/page/turn-into-page';
import { translateToolTitle, translateToolName } from '../utils/tools';

/**
 * Inline tools for converting blocks
 */
export class ConvertInlineTool implements InlineTool {
  public static describe = BUILT_IN_INLINE_DESCRIPTIONS.convertTo;

  /**
   * Specifies Tool as Inline Toolbar Tool
   */
  public static isInline = true;

  private readonly api: API;

  /**
   * API for working with blok blocks
   */
  private readonly blocksAPI: Blocks;

  /**
   * API for working with Selection
   */
  private readonly selectionAPI: Selection;

  /**
   * API for working with Tools
   */
  private readonly toolsAPI: Tools;

  /**
   * I18n API
   */
  private readonly i18nAPI: I18n;

  /**
   * I18n instance wrapper for tool utilities
   */
  private readonly i18nInstance: ConvertMenuI18n;

  /**
   * API for working with Caret
   */
  private readonly caretAPI: Caret;

  /**
   * Notifier API, used to report a conversion the document refused
   */
  private readonly notifierAPI: Notifier;

  /**
   * @param api - Blok API
   */
  constructor({ api }: { api: API }) {
    this.api = api;
    this.i18nAPI = api.i18n;
    this.blocksAPI = api.blocks;
    this.selectionAPI = api.selection;
    this.toolsAPI = api.tools;
    this.caretAPI = api.caret;
    this.notifierAPI = api.notifier;

    // Create wrapper that provides has()/getEnglishTranslation() for tool utilities.
    // Public API's t() returns the key itself when translation doesn't exist.
    this.i18nInstance = {
      t: (key, _vars) => this.i18nAPI.t(key),
      has: (key) => this.i18nAPI.t(key) !== key,
      getEnglishTranslation: (key) => this.i18nAPI.getEnglishTranslation(key),
    };
  }

  /**
   * Returns tool's UI config
   */
  public async render(): Promise<MenuConfig> {
    const currentSelection = SelectionUtils.get();

    if (currentSelection === null) {
      return [];
    }

    const currentBlock = this.blocksAPI.getBlockByElement(currentSelection.anchorNode as HTMLElement);

    if (currentBlock === undefined) {
      return [];
    }

    /**
     * Capture the caret offset within the current block while the genuine
     * selection is still live (before the fake background / submenu interaction).
     * Turn-into keeps the caret at this offset instead of forcing it to the end,
     * matching Notion and the markdown-shortcut conversion path.
     */
    const caretOffset = getCaretOffset();

    const allBlockTools = this.toolsAPI.getBlockTools() as BlockToolAdapter[];
    const convertibleTools = await getConvertibleToolsForBlock(currentBlock, allBlockTools, { keepCurrentVariant: true });

    const isOneType = !this.hasManyTypes();
    const pageTool = isOneType ? pageToolFor(this.api, allBlockTools, currentBlock.id) : null;
    const columnsTool = isOneType && convertibleTools.length > 0 ? columnsToolFor(this.api, allBlockTools, currentBlock.id) : null;
    const entries = buildConvertMenuEntries(columnsTool === null ? convertibleTools : [...convertibleTools, columnsTool], this.i18nInstance, pageTool);

    // The current type alone is not a choice.
    if (entries.every(entry => entry.isCurrent)) {
      return [];
    }

    const convertToItems = buildConvertMenuItems(
      entries,
      async (entry) => {
        if (entry.isCurrent) {
          return;
        }

        if (pageTool !== null && entry.toolName === pageTool.name) {
          await runConvert(this.api, () => turnIntoPage(this.api, pageTool, currentBlock.id));

          return;
        }

        if (columnsTool !== null && entry.toolName === columnsTool.name) {
          turnIntoColumns(this.api, currentBlock.id, Number(entry.data?.columnCount));
          this.caretAPI.setToBlock(currentBlock.id, 'default', caretOffset);

          return;
        }

        // The popover calls this handler synchronously and drops the promise,
        // so a rejected convert would escape unhandled.
        const newBlock = await runConvert(
          { notifier: this.notifierAPI,
            i18n: this.i18nAPI },
          () => this.blocksAPI.convert(currentBlock.id, entry.toolName, entry.data)
        );

        if (newBlock === null) {
          return;
        }

        this.caretAPI.setToBlock(newBlock, 'default', caretOffset);
      }
    );

    const currentHeading = entries.find(entry => entry.isCurrent);
    const currentBlockToolboxItem = currentHeading ?? await currentBlock.getActiveToolboxEntry();
    const currentBlockTitle = currentHeading?.title ?? (currentBlockToolboxItem
      ? translateToolTitle(this.i18nInstance, currentBlockToolboxItem, currentBlock.name)
      : translateToolName(this.i18nInstance, currentBlock.name, capitalize(currentBlock.name)));
    const isDesktop =  !isMobileScreen();
    const title = !isOneType ? this.i18nAPI.t('popover.multipleTypes') : currentBlockTitle;

    return {
      name: 'convert-to',
      icon: currentBlockToolboxItem?.icon,
      title,
      // Its name shows. The key must be there: the toolbar gives a hint to a tool without one.
      hint: undefined,
      children: {
        placement: 'beside',
        title: this.i18nAPI.t('popover.convertTo'),
        items: convertToItems,
        width: menuWidthPx('inline-turn-into', this.i18nAPI.getLocale?.()),
        onOpen: () => {
          if (isDesktop) {
            this.selectionAPI.setFakeBackground();
            this.selectionAPI.save();
          }
        },
        onClose: () => {
          if (isDesktop) {
            this.selectionAPI.restore();
            this.selectionAPI.removeFakeBackground();
          }
        },
      },
    };
  }

  /**
   * Whether the selection covers more than one block type. A line in a table
   * cell counts as its table, as Notion's range through a table reads "Multiple Types".
   */
  private hasManyTypes(): boolean {
    const range = SelectionUtils.range;

    if (range === null || range.collapsed) {
      return false;
    }
    const names = new Set<string>();

    return hostsOfRange(range).some((host) => {
      const cell = host.closest<HTMLElement>('[data-blok-table-cell-blocks]');
      const name = this.blocksAPI.getBlockByElement(cell ?? host)?.name;

      if (name !== undefined && !names.has(name) && shareOfHost(range, host) !== null) {
        names.add(name);
      }

      return names.size > 1;
    });
  }
}
