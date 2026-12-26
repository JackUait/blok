const ATTR = 'data-blok-table-emoji-line';
const BLOCKS = '[data-blok-table-cell-blocks]';
const CONTENT = ':scope > [data-blok-element] > [data-blok-element-content]';

/** A glyph drawn from the emoji font: plain text symbols such as © do not count. */
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}️/u;

/**
 * Marks each cell block whose text shows an emoji, so tables.css can grow its line by
 * the half pixel the reference gives an emoji line. Writes only on the child's content
 * wrapper (Child-holder decoration law), and watches text, not attributes, so its own
 * writes never wake it.
 */
export class TableEmojiLines {
  private readonly observer: MutationObserver;

  constructor(private readonly grid: HTMLElement) {
    this.observer = new MutationObserver(records => this.syncTouched(records));
    this.observer.observe(grid, { childList: true, characterData: true, subtree: true });
    this.sync(grid);
  }

  public destroy(): void {
    this.observer.disconnect();
  }

  /** Looks only where something changed: a table can hold thousands of cells, and typing changes one. */
  private syncTouched(records: MutationRecord[]): void {
    const touched = new Set<HTMLElement>();

    for (const { target, addedNodes } of records) {
      const blocks = this.ownBlocksAround(target);

      if (blocks !== null) {
        touched.add(blocks);
      } else {
        addedNodes.forEach(node => node instanceof HTMLElement && this.sync(node));
      }
    }
    touched.forEach(blocks => this.syncBlocks(blocks));
  }

  /** The cell container of this grid around a node, past any table nested in the cell. */
  private ownBlocksAround(node: Node | null): HTMLElement | null {
    const element = node instanceof Element ? node : node?.parentElement;
    const blocks = element?.closest<HTMLElement>(BLOCKS) ?? null;

    return blocks === null || blocks.closest('table') === this.grid ? blocks : this.ownBlocksAround(blocks.parentElement);
  }

  private sync(root: HTMLElement): void {
    for (const blocks of root.querySelectorAll<HTMLElement>(BLOCKS)) {
      if (blocks.closest('table') === this.grid) {
        this.syncBlocks(blocks);
      }
    }
  }

  private syncBlocks(blocks: HTMLElement): void {
    for (const content of blocks.querySelectorAll<HTMLElement>(CONTENT)) {
      content.toggleAttribute(ATTR, EMOJI.test(content.textContent ?? ''));
    }
  }
}
