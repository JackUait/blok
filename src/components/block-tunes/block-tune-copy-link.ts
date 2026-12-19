import { BUILT_IN_TUNE_DESCRIPTIONS } from '../../shared/tool-descriptions/inline';
import type { API, BlockAPI, BlockTune } from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { IconLink20 } from '../icons';
import { beautifyShortcut } from '../utils/string';

/** Live tunes, in creation order. Every block has one. */
const liveTunes = new Set<CopyLinkTune>();

/**
 * One document listener serves every tune: a listener per block made adding
 * and removing them grow with the document.
 * Notion handles the key only when one block is selected (RULES K38). A
 * selected parent's children are selected with it, so they do not count.
 * @param event - document keydown
 */
const onDocumentKeydown = (event: KeyboardEvent): void => {
  if (!(event.metaKey && event.ctrlKey && event.code === 'KeyL')) {
    return;
  }

  const selected = [...liveTunes].filter((tune) => tune.isSelected);
  const selectedIds = new Set(selected.map((tune) => tune.blockId));
  const roots = selected.filter((tune) => tune.parentId === null || !selectedIds.has(tune.parentId));

  if (roots.length !== 1) {
    return;
  }
  event.preventDefault();
  void roots[0].handleClick();
};

/**
 * @class CopyLinkTune
 * @classdesc Blok's default tune that copies a direct link to the block to the clipboard
 */
export class CopyLinkTune implements BlockTune {
  public static describe = BUILT_IN_TUNE_DESCRIPTIONS.copyLink;

  /**
   * Set Tool is Tune
   */
  public static readonly isTune = true;

  /**
   * Property that contains Blok API methods
   */
  private readonly api: API;

  /**
   * The block this tune is attached to
   */
  private readonly block: BlockAPI;

  /**
   * @param params - constructor params
   * @param params.api - Blok's API
   * @param params.block - BlockAPI for the current block
   */
  constructor({ api, block }: { api: API; block: BlockAPI }) {
    this.api = api;
    this.block = block;

    if (liveTunes.size === 0) {
      document.addEventListener('keydown', onDocumentKeydown);
    }
    liveTunes.add(this);
  }

  /** True while this tune's block is selected. */
  public get isSelected(): boolean {
    return this.block.selected;
  }

  public get blockId(): string {
    return this.block.id;
  }

  public get parentId(): string | null {
    return this.block.parentId;
  }

  /**
   * Tune's appearance in block settings menu
   */
  public render(): MenuConfig {
    /**
     * Read-only never selects a block on its own, so the shortcut can only ever
     * fire while this very menu is open. Advertising it there — in the visible
     * label and in the aria-keyshortcuts the popover derives from it — promises
     * a keystroke the user cannot reach from the page.
     */
    const secondaryLabel = this.api.readOnly.isEnabled ? undefined : beautifyShortcut('CTRL+CMD+L');

    return {
      icon: IconLink20,
      title: this.api.i18n.t('blockSettings.copyLink'),
      name: 'copy-link',
      secondaryLabel,
      onActivate: (): Promise<void> => this.handleClick(),
    };
  }

  /**
   * Remove the keyboard shortcut listener
   */
  public destroy(): void {
    if (liveTunes.delete(this) && liveTunes.size === 0) {
      document.removeEventListener('keydown', onDocumentKeydown);
    }
  }

  /**
   * Copy block link to clipboard and notify user. A block that stands for
   * something else, like a page, copies that thing's url instead.
   */
  public async handleClick(): Promise<void> {
    await copyBlockLinks(this.api, [this.block]);
  }
}

/**
 * Copy links to blocks as one text, a blank line apart (Notion's "Copy links
 * to all"), and show one toast. A block with a `copyLink` (a page) gives that
 * url; any other block gives this page's url with its id as the anchor.
 * @param api - Blok's API, for the toast
 * @param blocks - the blocks, in order
 */
export const copyBlockLinks = async (api: API, blocks: ReadonlyArray<Pick<BlockAPI, 'id' | 'copyLink'>>): Promise<void> => {
  const baseUrl = window.location.href.split('#')[0];
  const text = blocks
    .map(({ id, copyLink }) => (typeof copyLink === 'string' ? copyLink : `${baseUrl}#${encodeURIComponent(id)}`))
    .join('\n\n');

  try {
    await navigator.clipboard.writeText(text);
    api.notifier?.show({ message: api.i18n?.t('blockSettings.copyLinkSuccess') ?? '', style: 'success', time: 2000 });
  } catch {
    api.notifier?.show({ message: api.i18n?.t('blockSettings.copyLinkError') ?? '', style: 'error', time: 3000 });
  }
};
