import { PopoverDesktop, popoverOrSheet } from '../../../components/utils/popover';
import type { PopoverVirtualPositionParams } from '../../../../types/utils/popover/popover';
import { PopoverEvent } from '../../../../types/utils/popover/popover-event';

import { buildPasteMenuItems, type PasteMenuI18n } from './items';
import { menuWidthPx } from '../../../components/utils/popover/menu-width';
import {
  buildPasteMenuOptions,
  type PasteMenuActionType,
  type PasteMenuContext,
  type PasteMenuOption,
} from './options';

/** Extends the menu context, so a new policy key reaches the options with no copy step. */
export interface PasteMenuOpenParams extends PasteMenuContext {
  /** The pasted URL the menu acts on. */
  url: string;
  /** Caret rect to anchor the popover at, or null to let the popover self-place. */
  position: DOMRect | null;
  /**
   * Element the popover is bound to. Registers it with the popover registry so
   * the global Escape handler can dismiss it; placement still uses `position`.
   */
  trigger?: HTMLElement;
  /**
   * Effective editor direction for the virtual fallback when no live trigger
   * exists.
   */
  direction?: 'ltr' | 'rtl';
  /** Called with the chosen action when the user picks an item. */
  onSelect: (type: PasteMenuActionType) => void;
  /** Called when the menu closes without a pick (e.g. Escape) so the paste isn't lost. */
  onDismiss: () => void;
}

export interface LinkPasteMenu {
  open(params: PasteMenuOpenParams): void;
  destroy?(): void;
}

/**
 * Actions the live menu serves for any URL. A URL `mention` would save as a
 * plain link, since no inline tool keeps its markup; only a page mention,
 * which saves as a page reference, is served.
 */
const LIVE_ACTIONS: ReadonlySet<PasteMenuActionType> = new Set<PasteMenuActionType>([
  'plain',
  'bookmark',
  'embed',
]);

/** The options the live menu shows for `url`. */
export const buildLivePasteMenuOptions = (url: string, context: PasteMenuContext): PasteMenuOption[] =>
  buildPasteMenuOptions(url, context).filter((option) =>
    LIVE_ACTIONS.has(option.type) || (option.type === 'mention' && context.pageId !== undefined));

const virtualPositionParams = (
  position: DOMRect | null,
  positionContext?: HTMLElement
): PopoverVirtualPositionParams => {
  if (position === null) {
    return {};
  }

  if (positionContext !== undefined) {
    return {
      position,
      positionContext,
    };
  }

  return {
    position,
    positionLifecycle: 'dismiss-on-nested-scroll',
  };
};

/**
 * Notion-style popover shown on URL paste. Builds the applicable options, renders
 * them via the editor Popover at the caret, and reports the user's choice.
 */
export class PasteMenuController implements LinkPasteMenu {
  private popover: PopoverDesktop | null = null;

  private closeSilently: () => void = () => undefined;

  constructor(private readonly i18n: PasteMenuI18n) {}

  public open(params: PasteMenuOpenParams): void {
    this.closeExisting();

    const options = buildLivePasteMenuOptions(params.url, params);

    // Mutable flags held on a const object (the lint config forbids `let`).
    const state = { picked: false, closed: false };

    const items = buildPasteMenuItems(
      options,
      this.i18n,
      (type) => {
        state.picked = true;
        params.onSelect(type);
      },
      params.url
    );

    const { trigger } = params;
    const place = {
      items,
      flippable: true,
      width: menuWidthPx('paste-url-menu', this.i18n.getLocale?.()),
      ...(params.direction ? { direction: params.direction } : {}),
      ...virtualPositionParams(params.position, trigger),
    };
    const popover = trigger === undefined
      ? new PopoverDesktop(place)
      : popoverOrSheet({ ...place, trigger }, { title: params.url, close: this.i18n.t('find.close'), back: this.i18n.t('a11y.back') });

    this.popover = popover;

    // Own our Escape dismissal: the menu lives in the top layer where the
    // editor's global Escape→registry chain doesn't reliably reach it. Listen on
    // window (capture) so we run before the editor's document-level handler, and
    // stop the event so it doesn't also drive navigation mode / selection.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        popover.hide();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    // Reentrancy-guarded: destroy() calls hide(), which re-emits Closed. The
    // guard makes finalize idempotent so we neither recurse nor dismiss twice.
    const finalize = (): void => {
      if (state.closed) {
        return;
      }

      state.closed = true;
      window.removeEventListener('keydown', onKeyDown, true);

      if (this.popover === popover) {
        this.popover = null;
      }

      if (!state.picked) {
        params.onDismiss();
      }

      popover.destroy();
    };

    popover.on(PopoverEvent.Closed, finalize);

    this.closeSilently = (): void => {
      state.picked = true;
      popover.hide();
    };

    popover.show();
  }

  /**
   * Closes an open menu without calling onDismiss: the editor is going away,
   * so there is no paste left to keep.
   */
  public destroy(): void {
    if (this.popover !== null) {
      this.closeSilently();
    }
  }

  private closeExisting(): void {
    if (this.popover) {
      this.popover.hide();
    }
  }
}
