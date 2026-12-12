import { Module } from '../__module';
import { DATA_ATTR } from '../constants/data-attributes';
import { DATE_MENTION_ATTR, shownDateLabel } from '../../shared/date-mention';
import { DATE_MENTION_CLASSES } from '../../shared/tool-classes/date-mention';

/**
 * Paints inline date mentions: an atomic chip that shows Today, Tomorrow,
 * Yesterday or the full date. The label is never saved; the sanitizer puts
 * the stored date text back.
 */
export class DateMentions extends Module {
  private observer: MutationObserver | null = null;

  public prepare(): void {
    const wrapper = this.Blok.UI.nodes.wrapper;

    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(wrapper, { childList: true, subtree: true, attributes: true, attributeFilter: [DATE_MENTION_ATTR] });
    this.sync();
  }

  public destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private sync(): void {
    if (this.isDestroyed) {
      return;
    }
    const wrapper = this.Blok.UI.nodes.wrapper;
    const now = new Date();
    const locale = this.Blok.I18n.getLocale();

    for (const chip of wrapper.querySelectorAll<HTMLElement>(`time[${DATE_MENTION_ATTR}]`)) {
      // A nested editor paints its own.
      if (chip.closest(`[${DATA_ATTR.editor}]`) === wrapper) {
        this.paint(chip, shownDateLabel(chip.getAttribute(DATE_MENTION_ATTR) ?? '', now, locale, this.Blok.I18n.t.bind(this.Blok.I18n)));
      }
    }
  }

  private paint(painted: HTMLElement, label: string): void {
    const chip = painted;

    // Each write is skipped when already right, or the observer would loop.
    if (chip.getAttribute(DATA_ATTR.mutationFree) !== 'true') {
      chip.setAttribute(DATA_ATTR.mutationFree, 'true');
    }
    if (chip.getAttribute('contenteditable') !== 'false') {
      chip.setAttribute('contenteditable', 'false');
    }
    if (chip.className !== DATE_MENTION_CLASSES) {
      chip.className = DATE_MENTION_CLASSES;
    }
    if (chip.textContent !== label) {
      chip.textContent = label;
    }
  }
}
