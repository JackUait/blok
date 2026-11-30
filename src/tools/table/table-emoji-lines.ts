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
    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(grid, { childList: true, characterData: true, subtree: true });
    this.sync();
  }

  public destroy(): void {
    this.observer.disconnect();
  }

  private sync(): void {
    for (const blocks of this.grid.querySelectorAll<HTMLElement>(BLOCKS)) {
      if (blocks.closest('table') !== this.grid) {
        continue;
      }

      for (const content of blocks.querySelectorAll<HTMLElement>(CONTENT)) {
        content.toggleAttribute(ATTR, EMOJI.test(content.textContent ?? ''));
      }
    }
  }
}
