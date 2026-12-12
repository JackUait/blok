import { Module } from '../__module';
import { DATA_ATTR } from '../constants/data-attributes';
import { DATE_MENTION_ATTR, parseDateKey, shownDateLabel } from '../../shared/date-mention';
import { DATE_MENTION_CLASSES } from '../../shared/tool-classes/date-mention';
import { DateMentionCard } from '../ui/date-mention-card';

/**
 * Paints inline date mentions: an atomic chip that shows Today, Tomorrow,
 * Yesterday or the full date. The label is never saved; the sanitizer puts
 * the stored date text back.
 */
export class DateMentions extends Module {
  private observer: MutationObserver | null = null;

  private readonly card = new DateMentionCard((chip) => {
    const date = parseDateKey(chip.getAttribute(DATE_MENTION_ATTR) ?? '');

    return date === null
      ? null
      : new Intl.DateTimeFormat(this.Blok.I18n.getLocale(), { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
  });

  public prepare(): void {
    const wrapper = this.Blok.UI.nodes.wrapper;

    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(wrapper, { childList: true, subtree: true, attributes: true, attributeFilter: [DATE_MENTION_ATTR] });
    this.sync();
    this.listeners.on(wrapper, 'mouseover', (event: Event) => {
      const chip = this.chipAt(event.target);

      if (chip !== null) {
        this.card.queue(chip);
      }
    });
    this.listeners.on(wrapper, 'mouseout', (event: Event) => {
      const chip = this.chipAt(event.target);
      const to = (event as MouseEvent).relatedTarget;

      if (chip !== null && !(to instanceof Node && chip.contains(to))) {
        this.card.hide();
      }
    });
    this.listeners.on(wrapper, 'mousedown', () => this.card.hide());
  }

  public destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.card.hide();
  }

  /** The chip under `target` that this editor paints, not a nested editor's. */
  private chipAt(target: EventTarget | null): HTMLElement | null {
    const chip = target instanceof Element ? target.closest<HTMLElement>(`time[${DATE_MENTION_ATTR}]`) : null;

    return chip !== null && chip.closest(`[${DATA_ATTR.editor}]`) === this.Blok.UI.nodes.wrapper ? chip : null;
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
