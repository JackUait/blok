import { Module } from '../__module';
import { DATA_ATTR } from '../constants/data-attributes';
import { PERSON_MENTION_ATTR } from '../../shared/person-mention';
import { PERSON_MENTION_AT_CLASSES, PERSON_MENTION_CLASSES } from '../../shared/tool-classes/person-mention';
import type { MentionPerson } from '../../../types/configs/people';
import { TODO_ASSIGNEE_SELECTOR } from './todoMeta';
import { logLabeled } from '../utils/logger';
import { PersonMentionCard, type PersonCardContent } from '../ui/person-mention-card';

export const PERSON_CHIP_SELECTOR = `span[${PERSON_MENTION_ATTR}]`;

/**
 * Person mentions: the host's people for the "@" menu, and the chips in text,
 * painted with the current name. DateMentions' observer calls `paint`, so one
 * scan serves both kinds of chip.
 */
export class PersonMentions extends Module {
  private people: readonly MentionPerson[] | null = null;
  private loading: Promise<readonly MentionPerson[]> | null = null;
  /** The last load failed: a paint stops asking; the next "@" menu or person picker asks again. */
  private failed = false;
  private readonly card = new PersonMentionCard((chip) => this.cardContent(chip));

  public prepare(): void {
    const wrapper = this.Blok.UI.nodes.wrapper;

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
        this.card.leave();
      }
    });
    this.listeners.on(wrapper, 'mousedown', () => this.card.hide());

    this.listeners.on(wrapper, 'click', (event: Event) => {
      const chip = this.chipAt(event.target);
      const open = this.config.people?.open;

      if (chip !== null && open !== undefined) {
        event.preventDefault();
        open(chip.getAttribute(PERSON_MENTION_ATTR) ?? '');
      }
    });
  }

  public destroy(): void {
    this.card.hide();
  }

  /** Whether the host gave people to mention. */
  public get enabled(): boolean {
    return this.config.people !== undefined;
  }

  /** The current user's id, for the "(You)" mark. */
  public me(): string | undefined {
    return this.config.people?.me?.() ?? this.config.user?.id;
  }

  /** The host's people, once loaded; null before. */
  public get known(): readonly MentionPerson[] | null {
    return this.people;
  }

  /** Loads the host's people once. A failed load is asked again only by the next "@" menu or person picker. */
  public load(): Promise<readonly MentionPerson[]> {
    const people = this.config.people;

    if (this.people !== null || people === undefined) {
      return Promise.resolve(this.people ?? []);
    }
    this.loading ??= Promise.resolve()
      .then(() => people.list())
      .then((list) => {
        this.failed = false;
        this.people = Array.isArray(list) ? list.filter((person) => typeof person?.id === 'string' && person.id !== '' && typeof person.name === 'string') : [];
        this.loading = null;
        this.repaint();

        return this.people;
      }, (error: unknown) => {
        this.loading = null;
        this.failed = true;
        logLabeled('people.list() failed', 'warn', error);

        return [];
      });

    return this.loading;
  }

  /** Loads the people for a paint; `repaint` shows them. Not after a failure: a paint would ask without end. */
  public loadForPaint(): void {
    if (this.people === null && !this.failed) {
      void this.load();
    }
  }

  /** The person a chip names, if the host knows them. */
  public find(id: string): MentionPerson | undefined {
    return this.people?.find((person) => person.id === id);
  }

  /** Paints the chips this editor owns, from DateMentions' scan. */
  public paint(chips: readonly HTMLElement[]): void {
    if (chips.length > 0) {
      this.loadForPaint();
    }
    chips.forEach((chip) => this.paintChip(chip));
  }

  private cardContent(chip: HTMLElement): PersonCardContent | null {
    const person = this.find(chip.getAttribute(PERSON_MENTION_ATTR) ?? '');

    if (person === undefined) {
      return null;
    }
    const i18n = this.Blok.I18n;
    const you = person.id === this.me();

    return {
      person,
      name: you ? i18n.t('tools.database.personYou', { name: person.name }) : person.name,
      time: this.localTime(person.timeZone),
      email: you || person.email === undefined ? null : i18n.t('tools.database.propertyTypeEmail'),
    };
  }

  /** "6:19 PM local time" in the person's zone; null without a valid one. */
  private localTime(timeZone: string | undefined): string | null {
    if (timeZone === undefined) {
      return null;
    }
    try {
      const time = new Intl.DateTimeFormat(this.Blok.I18n.getLocale(), { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date());

      return this.Blok.I18n.t('tools.page.mentionLocalTime', { time });
    } catch {
      return null;
    }
  }

  private repaint(): void {
    if (this.isDestroyed) {
      return;
    }
    const own = (selector: string): HTMLElement[] =>
      Array.from(this.Blok.UI.nodes.wrapper.querySelectorAll<HTMLElement>(selector)).filter((element) => this.owns(element));

    this.paint(own(PERSON_CHIP_SELECTOR));
    this.Blok.TodoMeta.paint(own(TODO_ASSIGNEE_SELECTOR));
  }

  private owns(chip: Element): boolean {
    return chip.closest(`[${DATA_ATTR.editor}]`) === this.Blok.UI.nodes.wrapper;
  }

  private chipAt(target: EventTarget | null): HTMLElement | null {
    const chip = target instanceof Element ? target.closest<HTMLElement>(PERSON_CHIP_SELECTOR) : null;

    return chip !== null && this.owns(chip) ? chip : null;
  }

  private paintChip(painted: HTMLElement): void {
    const chip = painted;
    const saved = (chip.textContent ?? '').replace(/^@/, '');
    const name = this.find(chip.getAttribute(PERSON_MENTION_ATTR) ?? '')?.name ?? saved;
    const at = chip.firstChild;

    // Each write is skipped when already right, or the observer would loop.
    if (chip.getAttribute(DATA_ATTR.mutationFree) !== 'true') {
      chip.setAttribute(DATA_ATTR.mutationFree, 'true');
    }
    if (chip.getAttribute('contenteditable') !== 'false') {
      chip.setAttribute('contenteditable', 'false');
    }
    if (chip.className !== PERSON_MENTION_CLASSES) {
      chip.className = PERSON_MENTION_CLASSES;
    }
    const isPainted = at instanceof HTMLElement && at.textContent === '@' && chip.childNodes.length === 2 && chip.lastChild?.nodeType === Node.TEXT_NODE;

    if (isPainted && chip.lastChild?.textContent === name) {
      return;
    }
    const mark = document.createElement('span');

    mark.className = PERSON_MENTION_AT_CLASSES;
    mark.textContent = '@';
    chip.replaceChildren(mark, document.createTextNode(name));
  }
}
