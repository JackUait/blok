import { DATA_ATTR } from '../constants/data-attributes';
import { IconMail16 } from '../icons';
import { createPositionTracker, type PositionTracker } from '../utils/popover/anchored-position';
import { syncPortalDirection } from '../utils/portal-direction';
import { promoteToTopLayer, removeFromTopLayer } from '../utils/top-layer';
import { twJoin } from '../utils/tw';
import { safeHref } from '../utils/sanitize-url';
import type { MentionPerson } from '../../../types/configs/people';
import { personAvatar } from './person-avatar';

/** Notion shows the card about 420ms into a hover; the date card uses 400 too. */
const SHOW_DELAY = 400;
/** Notion keeps the card ~200ms after the pointer leaves the chip, so it can reach the card. */
const LEAVE_GRACE = 200;
/** Notion's card: 280 wide, 6px above the chip. */
const CARD_WIDTH = 280;
const GAP = 6;
/** Room kept from the window's edges. */
const EDGE = 8;

const CARD_CLASSES = twJoin(
  'fixed z-overlay top-0 left-0 flex flex-col gap-4',
  'bg-popover-bg rounded-(--blok-radius-surface) text-text-primary',
  'shadow-(--blok-shadow-outline-md)',
  'mobile:hidden'
);

const BUTTON_CLASSES = twJoin(
  'flex h-8 w-[122px] items-center justify-center gap-2 no-underline',
  'rounded-(--blok-radius-control) border border-(--blok-line-overlay)',
  'text-sm leading-[16.8px] font-medium text-text-primary',
  'hover:bg-item-hover-bg [&_svg]:size-4 [&_svg]:shrink-0'
);

/**
 * Notion's spot: above the chip, on its end edge. The shared anchored placement
 * always prefers below, so this one is placed here; it flips below only when
 * there is no room above, and stays inside the window.
 */
const placeAbove = (card: HTMLElement, chip: HTMLElement): void => {
  const anchor = chip.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const above = anchor.top - GAP - height;
  const top = above >= EDGE ? above : anchor.bottom + GAP;
  const end = getComputedStyle(card).direction === 'rtl' ? anchor.left : anchor.right - width;
  const left = Math.min(Math.max(end, EDGE), window.innerWidth - width - EDGE);

  card.style.setProperty('top', `${top}px`);
  card.style.setProperty('left', `${left}px`);
};

/** What the card shows for a person. */
export interface PersonCardContent {
  person: MentionPerson;
  /** "{name} (You)" when it is the current user, else the name. */
  name: string;
  /** "6:19 PM local time", or null without a time zone. */
  time: string | null;
  /** The Email button's label, or null to leave it out (the current user, or no email). */
  email: string | null;
}

/**
 * The profile card a person chip shows on hover, as Notion draws it: a 56px
 * avatar, the name, the role and the person's local time, and an Email button
 * for someone else. It sits 6px above the chip, on its end edge. Never on
 * focus: a click focuses the chip.
 */
export class PersonMentionCard {
  private card: HTMLElement | null = null;
  private chip: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tracker: PositionTracker | null = null;

  /** `content` gives what to show for a chip, or null for a person the host does not know. */
  constructor(private readonly content: (chip: HTMLElement) => PersonCardContent | null) {}

  public queue(chip: HTMLElement): void {
    if (this.chip === chip && this.card?.isConnected === true) {
      this.clearTimer();

      return;
    }
    if (this.chip === chip && this.timer !== null) {
      return;
    }
    this.hide();
    this.chip = chip;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.show(chip);
    }, SHOW_DELAY);
  }

  /** The pointer left the chip: the card waits a moment for it to arrive. */
  public leave(): void {
    if (this.card?.isConnected !== true) {
      this.hide();

      return;
    }
    this.clearTimer();
    this.timer = setTimeout(() => this.hide(), LEAVE_GRACE);
  }

  public hide(): void {
    this.clearTimer();
    this.tracker?.detach();
    this.tracker = null;
    this.chip = null;
    if (this.card !== null) {
      removeFromTopLayer(this.card);
      this.card.remove();
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private show(chip: HTMLElement): void {
    const content = this.content(chip);

    if (content === null || !chip.isConnected) {
      return;
    }
    const card = this.card ?? this.build();

    card.replaceChildren(...this.body(content));
    this.card = card;
    document.body.appendChild(card);
    syncPortalDirection(card, { source: chip });
    promoteToTopLayer(card);

    const place = (): void => {
      if (chip.isConnected) {
        placeAbove(card, chip);
      }
    };

    place();
    this.tracker = createPositionTracker(card, place);
    this.tracker.attach();
  }

  private body({ person, name, time, email }: PersonCardContent): HTMLElement[] {
    const head = document.createElement('div');
    const avatar = personAvatar(person, 56);
    const text = document.createElement('div');
    const line = (attr: string, value: string, classes: string): HTMLElement => {
      const element = document.createElement('div');

      element.setAttribute(attr, '');
      element.className = classes;
      element.textContent = value;

      return element;
    };

    head.className = 'flex gap-3';
    // Notion's avatar sits 2px lower than the text column.
    avatar.classList.add('mt-0.5');
    text.className = 'flex min-w-0 flex-col gap-[3px]';
    text.append(line('data-blok-person-card-name', name, 'truncate text-sm leading-5 font-semibold'));
    if (person.role !== undefined && person.role !== '') {
      text.append(line('data-blok-person-card-role', person.role, 'truncate text-[13px] leading-[18px] text-text-secondary'));
    }
    if (time !== null) {
      text.append(line('data-blok-person-card-time', time, 'truncate text-xs leading-4 text-(--blok-text-faint)'));
    }
    head.append(avatar, text);
    // `?` and `&` are encoded, so an address cannot add `?bcc=` or other headers.
    const href = email === null || person.email === undefined || person.email.trim() === ''
      ? null
      : safeHref(`mailto:${encodeURIComponent(person.email.trim()).replace(/%40/g, '@')}`);

    if (email === null || href === null) {
      return [head];
    }
    const actions = document.createElement('div');
    const button = document.createElement('a');
    const icon = document.createElement('template');
    const label = document.createElement('span');

    actions.className = 'flex gap-3';
    button.className = BUTTON_CLASSES;
    button.href = href;
    // A trusted constant from the icon module. Its indentation would join the label's text.
    icon.innerHTML = IconMail16.trim();
    label.textContent = email;
    const blanks = document.createTreeWalker(icon.content, NodeFilter.SHOW_TEXT);
    const drop: Node[] = [];

    while (blanks.nextNode() !== null) {
      drop.push(blanks.currentNode);
    }
    drop.filter((node) => node.textContent?.trim() === '').forEach((node) => node.parentNode?.removeChild(node));
    button.append(icon.content, label);
    actions.append(button);

    return [head, actions];
  }

  private build(): HTMLElement {
    const card = document.createElement('div');

    card.className = CARD_CLASSES;
    card.setAttribute(DATA_ATTR.testid, 'person-mention-card');
    // Blok's utilities and tokens apply only inside an interface root.
    card.setAttribute(DATA_ATTR.interface, 'person-mention-card');
    // Inline: the top-layer reset zeroes padding set by classes.
    card.style.boxSizing = 'border-box';
    card.style.padding = '12px';
    card.style.width = `${CARD_WIDTH}px`;
    // Outside the editor, so nothing passes the editor's font down.
    card.style.fontFamily = 'var(--blok-font-family, var(--blok-font-sans))';
    card.addEventListener('mouseover', () => this.clearTimer());
    card.addEventListener('mouseout', (event) => {
      const to = event.relatedTarget;

      if (!(to instanceof Node && (card.contains(to) || this.chip?.contains(to) === true))) {
        this.hide();
      }
    });

    return card;
  }
}
