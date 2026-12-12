import { DATA_ATTR } from '../constants/data-attributes';
import { IconCalendar16 } from '../icons';
import { createPositionTracker, positionFixedAnchored, type PositionTracker } from '../utils/popover/anchored-position';
import { syncPortalDirection } from '../utils/portal-direction';
import { promoteToTopLayer, removeFromTopLayer } from '../utils/top-layer';
import { twJoin } from '../utils/tw';

/** Notion shows the date card about 400ms into a hover (measured 413ms). */
const SHOW_DELAY = 400;

const CARD_CLASSES = twJoin(
  'fixed z-overlay top-0 left-0 flex items-center gap-1 whitespace-nowrap',
  'bg-popover-bg rounded-(--blok-radius-surface) text-[12px] leading-[18px] text-text-secondary',
  // A ring in the shadow, not a border, as Notion draws it: the card stays 26px tall.
  'shadow-(--blok-popover-box-shadow)',
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-text-primary',
  'mobile:hidden'
);

/**
 * The card a date chip shows on hover: a calendar and the full date, like
 * Notion's. Never on focus: a click focuses the chip.
 */
export class DateMentionCard {
  private card: HTMLElement | null = null;
  private chip: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tracker: PositionTracker | null = null;

  /** `text` gives the chip's full date, or null when it has none. */
  constructor(private readonly text: (chip: HTMLElement) => string | null) {}

  public queue(chip: HTMLElement): void {
    if (this.chip === chip && (this.timer !== null || this.card?.isConnected === true)) {
      return;
    }
    this.hide();
    this.chip = chip;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.show(chip);
    }, SHOW_DELAY);
  }

  public hide(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.tracker?.detach();
    this.tracker = null;
    this.chip = null;
    if (this.card !== null) {
      removeFromTopLayer(this.card);
      this.card.remove();
    }
  }

  private show(chip: HTMLElement): void {
    const text = this.text(chip);

    if (text === null || !chip.isConnected) {
      return;
    }
    const card = this.card ?? this.build();
    const icon = document.createElement('template');
    const label = document.createElement('span');

    icon.innerHTML = IconCalendar16.trim();
    label.textContent = text;
    card.replaceChildren(icon.content, label);
    this.card = card;
    document.body.appendChild(card);
    syncPortalDirection(card, { source: chip });
    promoteToTopLayer(card);

    const place = (): void => {
      if (chip.isConnected) {
        // Notion's card sits 6px under the chip, on its start edge.
        positionFixedAnchored(card, chip, { side: 'bottom', align: 'start', offset: 6 });
      }
    };

    place();
    this.tracker = createPositionTracker(card, place);
    this.tracker.attach();
  }

  private build(): HTMLElement {
    const card = document.createElement('div');

    card.className = CARD_CLASSES;
    card.setAttribute(DATA_ATTR.testid, 'date-mention-card');
    card.setAttribute('role', 'tooltip');
    // Blok's utilities and tokens apply only inside an interface root.
    card.setAttribute(DATA_ATTR.interface, 'date-mention-card');
    // Inline: the top-layer reset zeroes padding set by classes.
    card.style.boxSizing = 'border-box';
    card.style.padding = '4px 8px';
    // Outside the editor, so nothing passes the editor's font down.
    card.style.fontFamily = 'var(--blok-font-family, var(--blok-font-sans))';
    card.style.pointerEvents = 'none';

    return card;
  }
}
