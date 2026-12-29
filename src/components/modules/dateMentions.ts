import { Module } from '../__module';
import { DATA_ATTR } from '../constants/data-attributes';
import {
  DATE_MENTION_ATTR,
  DATE_MENTION_FORMAT_ATTR,
  DATE_MENTION_TIME_FORMAT_ATTR,
  DATE_MENTION_TIME_ZONE_ATTR,
} from '../../shared/date-mention';
import { DATE_MENTION_CLASSES } from '../../shared/tool-classes/date-mention';
import type { DateDisplay, DateFormat, PropertyDefinition, TimeFormat } from '../../shared/database/types';
import { applyDateDisplayChange, formatDateDisplay, HOUR_CYCLES } from '../../tools/database/cells/date-format';
import type { CellEditorHandle } from '../../tools/database/cells/types';
import { mayAddMatch } from '../utils/added-match';
import { loadSheet } from '../utils/lazy-styles';
import { isElementReadOnly } from '../utils/read-only-text';
import { DateMentionCard } from '../ui/date-mention-card';
import { PERSON_MENTION_ATTR } from '../../shared/person-mention';
import { PERSON_CHIP_SELECTOR } from './personMentions';
import { TODO_ASSIGNEE_SELECTOR } from './todoMeta';

// One scan for every kind of chip, and a to-do's assignees: this observer runs on every keystroke.
const CHIPS_SELECTOR = `time[${DATE_MENTION_ATTR}], ${PERSON_CHIP_SELECTOR}, ${TODO_ASSIGNEE_SELECTOR}`;

/** A chip with no Date format shows the relative one: Notion's "@today" stores `relative`. */
const displayOf = (chip: Element): DateDisplay => ({
  dateFormat: (chip.getAttribute(DATE_MENTION_FORMAT_ATTR) ?? 'relative') as DateFormat,
  ...(chip.hasAttribute(DATE_MENTION_TIME_FORMAT_ATTR) ? { timeFormat: chip.getAttribute(DATE_MENTION_TIME_FORMAT_ATTR) as TimeFormat } : {}),
  ...(chip.hasAttribute(DATE_MENTION_TIME_ZONE_ATTR) ? { timeZone: chip.getAttribute(DATE_MENTION_TIME_ZONE_ATTR) ?? undefined } : {}),
});

const DISPLAY_ATTRS: Record<keyof Omit<DateDisplay, 'defaultReminder'>, string> = {
  dateFormat: DATE_MENTION_FORMAT_ATTR,
  timeFormat: DATE_MENTION_TIME_FORMAT_ATTR,
  timeZone: DATE_MENTION_TIME_ZONE_ATTR,
};

/**
 * Paints inline date mentions: an atomic chip with a relative or formatted
 * label, a hover card with the full date, and the database date picker on a
 * click. The label is never saved; the sanitizer puts the stored date text back.
 */
export class DateMentions extends Module {
  private observer: MutationObserver | null = null;
  private picker: CellEditorHandle | null = null;

  /** Whether the last scan found a chip. Without one, only an added chip needs a new scan. */
  private hasChips = false;

  // Notion's card shows the form the chip does not: the full date under a
  // relative label, the relative day under any other format.
  private readonly card = new DateMentionCard((chip) => {
    const display = displayOf(chip);

    return this.text(chip, { ...display, dateFormat: display.dateFormat === 'relative' ? 'full' : 'relative' });
  });

  /** Whether the menus offer dates. Chips already in the document work either way. */
  public get enabled(): boolean {
    return this.config.dates !== false;
  }

  public prepare(): void {
    const wrapper = this.Blok.UI.nodes.wrapper;

    this.observer = new MutationObserver((records) => {
      if (this.hasChips || mayAddMatch(records, CHIPS_SELECTOR)) {
        this.sync();
      }
    });
    this.observer.observe(wrapper, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [DATE_MENTION_ATTR, PERSON_MENTION_ATTR, 'data-blok-todo-assignee', ...Object.values(DISPLAY_ATTRS)],
    });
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
    this.listeners.on(wrapper, 'click', (event: Event) => {
      const chip = this.chipAt(event.target);

      if (chip !== null && !isElementReadOnly(this.Blok, chip)) {
        event.preventDefault();
        void this.openPicker(chip);
      }
    });
  }

  public destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.card.hide();
    this.picker?.cancel();
    this.picker = null;
  }

  /** The chip under `target` that this editor paints, not a nested editor's. */
  private chipAt(target: EventTarget | null): HTMLElement | null {
    const chip = target instanceof Element ? target.closest<HTMLElement>(`time[${DATE_MENTION_ATTR}]`) : null;

    return chip !== null && chip.closest(`[${DATA_ATTR.editor}]`) === this.Blok.UI.nodes.wrapper ? chip : null;
  }

  private text(chip: Element, display: DateDisplay): string | null {
    return formatDateDisplay(
      chip.getAttribute(DATE_MENTION_ATTR),
      this.Blok.I18n.getLocale(),
      display,
      new Date(),
      HOUR_CYCLES[display.timeFormat ?? ''],
      this.Blok.I18n
    );
  }

  private sync(): void {
    if (this.isDestroyed) {
      return;
    }
    const wrapper = this.Blok.UI.nodes.wrapper;
    const people: HTMLElement[] = [];
    const assignees: HTMLElement[] = [];

    const chips = wrapper.querySelectorAll<HTMLElement>(CHIPS_SELECTOR);

    this.hasChips = chips.length > 0;
    for (const chip of chips) {
      // A nested editor paints its own.
      if (chip.closest(`[${DATA_ATTR.editor}]`) !== wrapper) {
        continue;
      }
      if (chip.tagName === 'TIME') {
        this.paint(chip, this.text(chip, displayOf(chip)) ?? chip.getAttribute(DATE_MENTION_ATTR) ?? '');
      } else if (chip.tagName === 'BUTTON') {
        assignees.push(chip);
      } else {
        people.push(chip);
      }
    }
    this.Blok.PersonMentions.paint(people);
    this.Blok.TodoMeta.paint(assignees);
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

  private async openPicker(chip: HTMLElement): Promise<void> {
    this.card.hide();
    this.picker?.close();
    const block = this.Blok.BlockManager.getBlockByChildNode(chip);
    // Loaded on the first click: the picker and its styles live with the database.
    const [{ openDateEditor }] = await Promise.all([import('../../tools/database/cells/date-editor'), loadSheet('database')]);

    if (block === undefined || !chip.isConnected || this.isDestroyed) {
      return;
    }
    const property: PropertyDefinition = {
      id: 'date-mention',
      name: this.Blok.I18n.t('tools.database.propertyTypeDate'),
      type: 'date',
      position: 'a0',
      date: displayOf(chip),
    };
    const change = (write: () => void): void => {
      this.Blok.YjsManager.startSubStep();
      write();
      block.dispatchChange();
      this.Blok.YjsManager.stopCapturing();
    };

    this.picker = openDateEditor(property, chip.getAttribute(DATE_MENTION_ATTR) ?? undefined, chip, {
      i18n: this.Blok.I18n,
      readOnly: false,
      locale: this.Blok.I18n.getLocale(),
      onCommit: (value) => change(() => {
        if (typeof value === 'string' && value !== '') {
          chip.setAttribute(DATE_MENTION_ATTR, value);
        } else {
          // Clear deletes the mention, as in Notion.
          chip.remove();
          this.picker?.cancel();
        }
      }),
      onDateDisplayChange: (displayChange) => change(() => {
        const next = applyDateDisplayChange(displayOf(chip), displayChange);

        (Object.keys(DISPLAY_ATTRS) as Array<keyof typeof DISPLAY_ATTRS>).forEach((key) => {
          const value = next[key];

          if (value === undefined || value === null) {
            chip.removeAttribute(DISPLAY_ATTRS[key]);
          } else {
            chip.setAttribute(DISPLAY_ATTRS[key], value);
          }
        });
      }),
      onClose: () => {
        this.picker = null;
      },
    });
  }
}
