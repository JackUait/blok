import { DATA_ATTR } from '../../constants/data-attributes';
import type { FindConfig, FindPlacement } from '../../../../types';
import type { PopoverItemParams } from '../../../../types/utils/popover/popover-item';
import { PopoverEvent } from '../../../../types/utils/popover/popover-event';
import { IconArrowUpSmall20, IconCheck20, IconCrossSmall20, IconLetterCase20, IconReplaceLoop20, IconReturn16 } from '../../icons';
import { hide as hideTooltip, onHover } from '../../utils/tooltip';
import { PopoverDesktop } from '../../utils/popover';
import { promoteToTopLayer, removeFromTopLayer } from '../../utils/top-layer';
import { createTooltipContent } from '../toolbar/tooltip';
import { menuWidthPx } from '../../utils/popover/menu-width';

import { bloom, cornerOf, hop, HOP_DELAY, HOP_MS, springEasing, SPRINGS, stretch, type Corner, type Hop, type HopSource } from './find-motion';

import type { FindOptions } from '../../../shared/text-match';

export interface FindBarCallbacks {
  onQueryChange(query: string): void;
  onNext(): void;
  onPrevious(): void;
  onClose(): void;
  onOptionsChange(options: FindOptions): void;
  onReplace(replacement: string): void;
  onReplaceAll(replacement: string): void;
  /** The replacement to preview changed; read it from `FindBar.replacement`. */
  onReplaceChange(): void;
}

export interface FindBarResults {
  /** 0-based index of the active match, -1 when none. */
  current: number;
  total: number;
  /** Matches Replace all can edit. Defaults to `total`. */
  replaceable?: number;
  /** Whether Replace can edit the active match. Defaults to true when there is one. */
  currentReplaceable?: boolean;
  /** Every editable match already reads like the replacement. */
  unchanged?: boolean;
  /** The active match already reads like the replacement. */
  currentUnchanged?: boolean;
}

export interface FindBarInit {
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** The editor's locale, read when a menu opens. */
  locale?: () => string;
  callbacks: FindBarCallbacks;
  isMac: boolean;
  /** Where the host wants the bar; see FindConfig. */
  placement?: FindPlacement;
  offset?: FindConfig['offset'];
}

/** How long the field's old text and count take to fade as a word hops in. */
const HOP_FADE_MS = 120;

const ATTR = {
  dock: 'data-blok-find',
  bar: 'data-blok-find-bar',
  row: 'data-blok-find-row',
  field: 'data-blok-find-field',
  counter: 'data-blok-find-counter',
  iconButton: 'data-blok-find-icon-button',
  options: 'data-blok-find-options',
  optionsActive: 'data-blok-find-options-active',
  optionsCount: 'data-blok-find-options-count',
  optionsMenu: 'data-blok-find-options-menu',
  divider: 'data-blok-find-divider',
  controls: 'data-blok-find-controls',
  replaceToggle: 'data-blok-find-replace-toggle',
  replaceRow: 'data-blok-find-replace-row',
  panel: 'data-blok-find-panel',
  rule: 'data-blok-find-rule',
  actions: 'data-blok-find-actions',
  textButton: 'data-blok-find-text-button',
  primary: 'data-blok-find-primary',
  active: 'data-blok-find-active',
  empty: 'data-blok-find-empty',
  overflow: 'data-blok-find-overflow',
  hopping: 'data-blok-find-hopping',
  bump: 'data-blok-find-bump',
  roll: 'data-blok-find-roll',
  rollFrom: 'data-blok-find-roll-from',
  open: 'data-blok-find-open',
  readOnly: 'data-blok-find-read-only',
  placement: 'data-blok-find-placement',
} as const;

/** Stands in for the current number, to find where a locale puts it. */
const CURRENT_MARK = '\uE000';

const PLACEMENTS: readonly FindPlacement[] = ['top-start', 'top-center', 'top-end', 'bottom-start', 'bottom-center', 'bottom-end'];

/** Keeps `aria-controls` ids unique across editors on one page. */
const idSequence = { next: 0 };

interface Shortcuts {
  next: string;
  previous: string;
  close: string;
  matchCase: string;
  wholeWord: string;
  replace: string;
  replaceAll: string;
}

const shortcutsFor = (isMac: boolean): Shortcuts => isMac
  ? { next: '⏎', previous: '⇧⏎', close: 'Esc', matchCase: '⌥C', wholeWord: '⌥W', replace: '⏎', replaceAll: '⌘⏎' }
  : { next: 'Enter', previous: 'Shift+Enter', close: 'Esc', matchCase: 'Alt+C', wholeWord: 'Alt+W', replace: 'Enter', replaceAll: 'Ctrl+Enter' };

const build = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {}
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  return element;
};

/**
 * Restarts a one-shot CSS animation keyed on an attribute.
 * @param element - the animated element
 * @param attribute - the attribute its keyframes hang on
 */
const replay = (element: HTMLElement, attribute: string): void => {
  element.removeAttribute(attribute);
  element.offsetWidth;
  element.setAttribute(attribute, '');
};

/**
 * A menu of the find bar. It never locks page scroll: the lock sets overflow
 * on <body>, and that cuts a smooth scroll to a match short.
 */
class FindMenu extends PopoverDesktop {
  protected override get locksPageScroll(): boolean {
    return false;
  }
}

export class FindBar {
  public readonly element: HTMLElement;

  private readonly t: FindBarInit['t'];
  private readonly locale: () => string;
  private readonly callbacks: FindBarCallbacks;
  private readonly isMac: boolean;

  private readonly bar: HTMLElement;
  private readonly field: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly counter: HTMLElement;
  private readonly replaceToggle: HTMLButtonElement;
  private readonly optionsButton: HTMLButtonElement;
  /** Screen readers hear each option's state in the menu, so the count is paint only. */
  private readonly optionsCount: HTMLElement;
  private readonly previousButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly replaceRow: HTMLElement;
  private readonly replaceInput: HTMLInputElement;
  private readonly replaceButton: HTMLButtonElement;
  private readonly replaceAllButton: HTMLButtonElement;

  private opened = false;
  private readOnly = false;
  private replaceOpen = false;
  private matchCase = false;
  private wholeWord = false;
  private readonly shortcuts: Shortcuts;
  /** Hint each replace button's tooltip shows now; null for the label and shortcut. */
  private readonly replaceHints = new Map<HTMLButtonElement, string | null | undefined>();
  private total = 0;
  private replaceable = 0;
  private currentReplaceable = false;
  private unchanged = false;
  private currentUnchanged = false;
  /** The count the counter shows now, -1 when it shows none. */
  private shown = { current: -1, total: 0 };

  private optionsMenu: PopoverDesktop | null = null;
  private readonly replaceField: HTMLElement;
  private motion: Animation[] = [];
  private flight: Hop | null = null;

  private readonly listeners: Array<() => void> = [];
  private inputResize: ResizeObserver | undefined;

  constructor(init: FindBarInit) {
    this.t = init.t;
    this.locale = init.locale ?? ((): string => 'en');
    this.callbacks = init.callbacks;
    this.isMac = init.isMac;
    this.shortcuts = shortcutsFor(this.isMac);

    const shortcuts = this.shortcuts;
    const replaceRowId = `blok-find-replace-${++idSequence.next}`;

    this.element = build('div', {
      [ATTR.dock]: '',
      [DATA_ATTR.keyboardOwner]: '',
      'data-blok-testid': 'find-dock',
    });
    this.element.hidden = true;
    this.element.toggleAttribute('inert', true);

    // A search landmark, not a dialog: the bar is non-modal and the page stays usable behind it.
    this.bar = build('div', {
      [ATTR.bar]: '',
      role: 'search',
      'aria-label': this.t('find.placeholder'),
      'data-blok-testid': 'find-bar',
    });

    const row = build('div', { [ATTR.row]: '' });

    this.replaceToggle = this.makeIconButton('find.toggleReplace', IconReplaceLoop20, 'find-replace-toggle');
    this.replaceToggle.setAttribute(ATTR.replaceToggle, '');
    this.replaceToggle.setAttribute('aria-expanded', 'false');
    this.replaceToggle.setAttribute('aria-controls', replaceRowId);

    this.field = build('div', { [ATTR.field]: '', 'data-blok-testid': 'find-field' });

    this.input = build('input', {
      type: 'search',
      'aria-label': this.t('find.placeholder'),
      placeholder: this.t('find.placeholder'),
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      'data-blok-testid': 'find-input',
    });

    this.counter = build('span', {
      [ATTR.counter]: '',
      'aria-live': 'polite',
      'aria-atomic': 'true',
      'data-blok-testid': 'find-counter',
    });

    this.field.append(this.input, this.counter);

    this.optionsButton = this.makeIconButton('find.options', IconLetterCase20, 'find-options');
    this.optionsButton.setAttribute(ATTR.options, '');
    this.optionsButton.setAttribute('aria-haspopup', 'menu');
    this.optionsButton.setAttribute('aria-expanded', 'false');
    this.optionsCount = build('span', { [ATTR.optionsCount]: '', 'data-blok-testid': 'find-options-count', 'aria-hidden': 'true' });
    this.optionsCount.hidden = true;
    this.optionsButton.append(this.optionsCount);
    this.previousButton = this.makeIconButton('find.previous', IconArrowUpSmall20, 'find-previous');
    // Published hook; nothing in Blok styles it.
    this.previousButton.setAttribute('data-blok-find-previous', '');
    this.nextButton = this.makeIconButton('find.next', IconArrowUpSmall20, 'find-next');
    this.nextButton.setAttribute('data-blok-find-next', '');
    this.closeButton = this.makeIconButton('find.close', IconCrossSmall20, 'find-close');

    const gap = (): HTMLElement => build('span', { [ATTR.divider]: '', 'aria-hidden': 'true' });
    const controls = build('div', { [ATTR.controls]: '' });

    controls.append(
      this.optionsButton,
      gap(),
      this.previousButton,
      this.nextButton,
      this.replaceToggle,
      gap(),
      this.closeButton
    );
    row.append(this.field, controls);

    this.replaceRow = build('div', { [ATTR.replaceRow]: '', id: replaceRowId, 'data-blok-testid': 'find-replace-row' });
    this.replaceRow.hidden = true;

    // find.css folds the row shut by this one child.
    const panel = build('div', { [ATTR.panel]: '' });
    const rule = build('div', { [ATTR.rule]: '', 'aria-hidden': 'true' });
    this.replaceField = build('div', { [ATTR.field]: '', 'data-blok-testid': 'find-replace-field' });

    this.replaceInput = build('input', {
      type: 'text',
      'aria-label': this.t('find.replacePlaceholder'),
      placeholder: this.t('find.replacePlaceholder'),
      autocomplete: 'off',
      spellcheck: 'false',
      'data-blok-testid': 'find-replace-input',
    });
    this.replaceField.append(this.replaceInput);

    this.replaceAllButton = this.makeTextButton('find.replaceAll', 'find-replace-all');
    this.replaceButton = this.makeTextButton('find.replace', 'find-replace');
    this.replaceButton.setAttribute(ATTR.primary, '');
    // No space between tags: the button's text stays its label alone.
    this.replaceButton.insertAdjacentHTML('beforeend', IconReturn16.trim().replace(/>\s+</g, '><'));
    const actions = build('div', { [ATTR.actions]: '' });

    actions.append(this.replaceAllButton, this.replaceButton);
    panel.append(rule, this.replaceField, actions);
    this.replaceRow.append(panel);

    this.bar.append(row, this.replaceRow);
    this.element.append(this.bar);

    this.bindTooltip(this.optionsButton, 'find.options');
    this.bindTooltip(this.replaceToggle, 'find.replace');
    this.bindTooltip(this.previousButton, 'find.previous', shortcuts.previous);
    this.bindTooltip(this.nextButton, 'find.next', shortcuts.next);
    this.bindTooltip(this.closeButton, 'find.close', shortcuts.close);

    this.listen(this.input, 'input', () => this.handleInput());
    this.listen(this.input, 'input', () => this.syncOverflow());
    this.listen(this.input, 'scroll', () => this.syncOverflow());
    this.listen(this.bar, 'keydown', (event) => this.handleKeydown(event));
    this.listen(this.replaceToggle, 'click', () => {
      this.setReplaceOpen(!this.replaceOpen);
      // The caret goes where the reader types next. A closed row cannot keep it.
      (this.replaceOpen ? this.replaceInput : this.input).focus({ preventScroll: true });
    });
    // close() froze the motion for the fade; once faded, let it go. Chrome ends
    // the fade with transitioncancel, as display:none lands when it finishes.
    const faded = (event: TransitionEvent): void => {
      if (event.target === this.element && !this.opened) {
        this.stopMotion();
      }
    };

    this.listen(this.element, 'transitionend', faded);
    this.listen(this.element, 'transitioncancel', faded);
    this.listen(this.optionsButton, 'click', () => this.toggleOptionsMenu());
    this.listen(this.previousButton, 'click', () => this.callbacks.onPrevious());
    this.listen(this.nextButton, 'click', () => this.callbacks.onNext());
    this.listen(this.closeButton, 'click', () => this.callbacks.onClose());
    this.listen(this.replaceButton, 'click', () => this.callbacks.onReplace(this.replaceInput.value));
    this.listen(this.replaceAllButton, 'click', () => this.replaceAll());
    this.listen(this.replaceInput, 'input', () => this.callbacks.onReplaceChange());
    this.listen(this.counter, 'animationend', () => this.counter.removeAttribute(ATTR.bump));
    this.watchInputWidth();
    this.place(init.placement, init.offset);

    this.renderResults();
  }

  public get isOpen(): boolean {
    return this.opened;
  }

  public get query(): string {
    return this.input.value;
  }

  /** The text to preview in place of each match: null while the replace row is closed, '' for a delete. */
  public get replacement(): string | null {
    return this.replaceOpen ? this.replaceInput.value : null;
  }

  public get options(): FindOptions {
    return { matchCase: this.matchCase, wholeWord: this.wholeWord };
  }

  public open(init: { query?: string; replace?: boolean; readOnly: boolean; hop?: HopSource | null; selection?: [number, number] }): void {
    // The same word hopping in again: its old copy in the field fades instead of blinking out.
    const again = init.query !== undefined && init.query !== '' && this.input.value === init.query;

    this.setReadOnly(init.readOnly);

    if (init.replace === true && !this.readOnly) {
      this.setReplaceOpen(true);
    }

    if (this.opened) {
      if (init.query !== undefined) {
        this.input.value = init.query;
        this.callbacks.onQueryChange(init.query);
      }

      this.focusQuery();
      this.playHop(init.hop ?? null, 0, again);

      return;
    }

    this.opened = true;
    this.element.hidden = false;
    this.element.toggleAttribute('inert', false);
    // The top layer sits above every stacking context a host page can build.
    promoteToTopLayer(this.element);

    // The hop measures the field with the query already in it.
    if (init.query !== undefined) {
      this.input.value = init.query;
    }

    this.stopMotion();
    const hopping = this.playHop(init.hop ?? null, HOP_DELAY, again);

    this.track(...bloom({
      dock: this.element,
      bar: this.bar,
      field: this.field,
      counter: hopping ? null : this.counter,
      controls: [this.optionsButton, this.previousButton, this.nextButton, this.replaceToggle, this.closeButton].filter((control) => !control.hidden),
    }, this.corner()));

    // A reopened bar keeps its last query, which must be searched again.
    if (init.query !== undefined || this.input.value !== '') {
      this.callbacks.onQueryChange(this.input.value);
    }

    this.focusQuery();

    // Text typed while the bar loaded keeps its caret, so the next key lands where the reader expects.
    if (init.selection !== undefined) {
      this.input.setSelectionRange(...init.selection);
    }
  }

  public close(): void {
    if (!this.opened) {
      return;
    }

    this.flight?.end();
    // Paused, not cancelled, so the fade starts from this frame.
    // Running ones only: pause() brings a cancelled one back to its first frame.
    this.motion.filter((animation) => animation.playState === 'running').forEach((animation) => animation.pause());
    this.opened = false;
    hideTooltip();
    this.optionsMenu?.hide();
    // `hidden` and `inert` land now; the exit animation rides a discrete `display` transition in find.css.
    this.element.toggleAttribute('inert', true);
    this.element.hidden = true;
    removeFromTopLayer(this.element);
  }

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.bar.toggleAttribute(ATTR.readOnly, readOnly);
    this.syncControls();

    const label = this.t(readOnly ? 'find.placeholder' : 'find.findOrReplace');

    this.input.placeholder = label;
    this.input.setAttribute('aria-label', label);

    if (readOnly) {
      this.setReplaceOpen(false);
    }
  }

  public setResults(results: FindBarResults): void {
    this.total = results.total;
    this.replaceable = results.replaceable ?? results.total;
    this.currentReplaceable = results.currentReplaceable ?? results.current >= 0;
    this.unchanged = results.unchanged === true;
    this.currentUnchanged = results.currentUnchanged === true;
    this.renderResults(results.current);
  }

  public destroy(): void {
    this.flight?.end();
    this.stopMotion();
    this.opened = false;
    hideTooltip();
    this.optionsMenu?.destroy();
    this.listeners.forEach((remove) => remove());
    this.listeners.length = 0;
    this.inputResize?.disconnect();
    removeFromTopLayer(this.element);
    this.element.remove();
  }

  /**
   * Pin the bar where the host configured it. find.css does the placing; an
   * unknown placement or a non-finite offset falls back to the default.
   * @param placement - window corner or edge
   * @param offset - distance from the named edges, in px
   */
  private place(placement: FindPlacement | undefined, offset: FindConfig['offset']): void {
    const known = placement !== undefined && PLACEMENTS.includes(placement);

    this.element.setAttribute(ATTR.placement, known ? placement : 'top-end');

    for (const [axis, value] of [['x', offset?.x], ['y', offset?.y]] as const) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        this.element.style.setProperty(`--blok-find-offset-${axis}`, `${value}px`);
      }
    }
  }

  private focusQuery(): void {
    this.input.focus({ preventScroll: true });
    this.input.select();
  }

  private handleInput(): void {
    this.flight?.end();

    if (!this.opened) {
      return;
    }

    if (this.input.value === '') {
      this.total = 0;
      this.renderResults();
    }

    this.callbacks.onQueryChange(this.input.value);
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (!this.opened || event.isComposing) {
      return;
    }

    if (event.key === 'Escape') {
      // One Escape closes one layer: a host dialog around the editor must stay open.
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onClose();

      return;
    }

    const target = event.target;
    const inFind = target === this.input;
    const inReplace = target === this.replaceInput;

    if (!inFind && !inReplace) {
      return;
    }

    // `code`, not `key`: macOS Option turns C into ç and W into ∑.
    if (event.altKey && !event.metaKey && !event.ctrlKey && (event.code === 'KeyC' || event.code === 'KeyW')) {
      event.preventDefault();
      this.toggleOption(event.code === 'KeyC' ? 'matchCase' : 'wholeWord');

      return;
    }

    const isArrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';

    // Modified arrows stay the field's: Shift selects, Alt/Cmd jump the caret.
    if (inFind && isArrow && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();

      if (event.key === 'ArrowUp') {
        this.callbacks.onPrevious();
      } else {
        this.callbacks.onNext();
      }

      return;
    }

    if (event.key !== 'Enter') {
      return;
    }

    if (inFind) {
      event.preventDefault();

      if (event.shiftKey) {
        this.callbacks.onPrevious();
      } else {
        this.callbacks.onNext();
      }

      return;
    }

    event.preventDefault();

    if (this.readOnly) {
      return;
    }

    const mod = this.isMac ? event.metaKey : event.ctrlKey;
    const otherMod = this.isMac ? event.ctrlKey : event.metaKey;

    if (otherMod || event.altKey || event.shiftKey) {
      return;
    }

    if (mod && !this.replaceAllButton.disabled) {
      this.replaceAll();
    }

    if (!mod && !this.replaceButton.disabled) {
      this.replaceButton.click();
    }
  }

  private toggleOption(option: 'matchCase' | 'wholeWord', fromMenu = false): void {
    if (option === 'matchCase') {
      this.matchCase = !this.matchCase;
    } else {
      this.wholeWord = !this.wholeWord;
    }

    // The menu's rows cannot be re-checked from outside, so a shortcut closes it.
    if (!fromMenu) {
      this.optionsMenu?.hide();
    }

    const on = Number(this.matchCase) + Number(this.wholeWord);

    this.optionsButton.toggleAttribute(ATTR.optionsActive, on > 0);
    this.optionsCount.textContent = String(on);
    this.optionsCount.hidden = on === 0;
    this.callbacks.onOptionsChange(this.options);
  }

  private toggleOptionsMenu(): void {
    if (this.optionsMenu !== null) {
      this.optionsMenu.hide();

      return;
    }

    const shortcuts = this.shortcuts;
    const row = (option: 'matchCase' | 'wholeWord', labelKey: string, shortcut: string): PopoverItemParams => ({
      title: this.t(labelKey),
      name: option,
      toggle: true,
      isActive: this[option],
      secondaryLabel: shortcut,
      // find.css shows it only on a row that is on.
      trailingIcon: IconCheck20,
      onActivate: () => this.toggleOption(option, true),
    });

    this.optionsMenu = this.openMenu(this.optionsButton, ATTR.optionsMenu, [
      row('matchCase', 'find.matchCase', shortcuts.matchCase),
      row('wholeWord', 'find.wholeWord', shortcuts.wholeWord),
    ], (menu) => {
      if (this.optionsMenu !== menu) {
        return false;
      }
      this.optionsMenu = null;

      return true;
    });
    this.optionsMenu.show();
  }

  private replaceAll(): void {
    this.callbacks.onReplaceAll(this.replaceInput.value);
  }

  /**
   * Build a menu for one of the bar's buttons. The caller stores it, then shows it.
   * @param release - clears the caller's slot; false when the menu is no longer the current one
   */
  private openMenu(
    trigger: HTMLButtonElement,
    attribute: string,
    items: PopoverItemParams[],
    release: (menu: PopoverDesktop) => boolean
  ): PopoverDesktop {
    const menu = new FindMenu({ items, trigger, flippable: true, width: menuWidthPx('find-options', this.locale()) });

    // One Escape closes one layer: the menu, not the bar. Window capture runs
    // before the bar's own handler and the popover registry's.
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        menu.hide();
      }
    };

    menu.getElement().setAttribute(attribute, '');
    menu.on(PopoverEvent.Closed, () => {
      window.removeEventListener('keydown', onKeydown, true);

      if (!release(menu)) {
        return;
      }

      trigger.setAttribute('aria-expanded', 'false');

      // A row click or Escape would leave focus on <body>, where the bar's keys stop working.
      if (this.opened && (document.activeElement === document.body || (document.activeElement !== null && menu.hasNode(document.activeElement)))) {
        trigger.focus({ preventScroll: true });
      }

      menu.destroy();
    });

    window.addEventListener('keydown', onKeydown, true);
    trigger.setAttribute('aria-expanded', 'true');

    return menu;
  }

  private corner(): Corner {
    return cornerOf(this.element.getAttribute(ATTR.placement) ?? 'top-end', this.element.getAttribute('dir') === 'rtl');
  }

  /** @returns true when a word is in flight */
  private playHop(source: HopSource | null, delay: number, fadeText: boolean): boolean {
    this.flight?.end();

    if (source === null) {
      return false;
    }

    // Set once the flight starts; an interrupted hop cancels it so the counter shows at once.
    const roll: { counter?: Animation } = {};

    this.flight = hop(this.element, source, this.input, delay, (landed) => {
      this.flight = null;
      this.field.removeAttribute(ATTR.hopping);

      if (!landed) {
        roll.counter?.cancel();
      }
    });

    if (this.flight === null) {
      return false;
    }

    // Paint only: the counter's text, and what it announces, is already current.
    // One animation fades the old count out and rolls the new one in, so there is no frame where it blinks.
    const spring = springEasing(SPRINGS.calm);
    const rollAt = delay + HOP_MS;
    const total = rollAt + spring.duration;

    roll.counter = this.counter.animate([
      { opacity: 1, translate: '0 0', easing: 'ease-out' },
      { opacity: 0, translate: '0 0', offset: HOP_FADE_MS / total },
      { opacity: 0, translate: '0 6px', offset: rollAt / total, easing: spring.easing },
      { opacity: 1, translate: '0 0' },
    ], { duration: total });
    this.track(roll.counter);

    if (fadeText) {
      this.track(this.input.animate([{ color: getComputedStyle(this.input).color }, { color: 'transparent' }], { duration: HOP_FADE_MS, easing: 'ease-out' }));
    }
    // Last: a throw above must not leave the field's text hidden.
    this.field.setAttribute(ATTR.hopping, '');

    return true;
  }

  /** Drops ended animations as it adds, so an open bar's list stays bounded. */
  private track(...animations: Animation[]): void {
    this.motion = [
      ...this.motion.filter((animation) => animation.playState !== 'idle' && animation.playState !== 'finished'),
      ...animations,
    ];
  }

  private stopMotion(): void {
    this.motion.forEach((animation) => animation.cancel());
    this.motion = [];
  }

  private setReplaceOpen(open: boolean): void {
    const next = open && !this.readOnly;
    const changed = next !== this.replaceOpen;
    // Read before the row shows: the stretch springs from this size. A closed
    // bar needs none, as the bloom that follows covers both rows.
    const from = changed && next && this.opened ? { width: this.bar.offsetWidth, height: this.bar.offsetHeight } : null;

    this.replaceOpen = next;
    this.replaceRow.hidden = !next;

    this.replaceToggle.setAttribute('aria-expanded', String(next));
    this.bar.toggleAttribute(ATTR.open, next);

    if (from !== null) {
      this.stopMotion();
      this.motion = stretch({
        dock: this.element,
        bar: this.bar,
        field: this.replaceField,
        buttons: [this.replaceAllButton, this.replaceButton],
      }, from, this.corner());
    }

    // A stretch left running would paint the tall skin over a collapsing row.
    if (changed && !next) {
      this.stopMotion();
    }

    if (changed) {
      this.callbacks.onReplaceChange();
    }
  }

  private renderResults(current = -1): void {
    const hasQuery = this.input.value !== '';
    const noResults = hasQuery && this.total === 0;
    const text = this.counterText(current, noResults);

    if (this.counter.textContent !== text && !this.rollCounter(current, text)) {
      this.counter.textContent = text;

      if (text !== '') {
        replay(this.counter, ATTR.bump);
      }
    }

    this.shown = { current: this.total > 0 ? current : -1, total: this.total };

    this.field.toggleAttribute(ATTR.empty, noResults);
    this.syncControls();

    if (noResults) {
      this.input.setAttribute('aria-invalid', 'true');
    } else {
      this.input.removeAttribute('aria-invalid');
    }


    const none = this.total === 0;
    const disabled = new Map([
      [this.previousButton, none],
      [this.nextButton, none],
      [this.replaceButton, none || !this.currentReplaceable],
      [this.replaceAllButton, none || this.replaceable === 0],
    ]);
    const focused = document.activeElement;

    // A disabled button drops focus to <body>, where Escape no longer reaches the bar.
    if (focused instanceof HTMLButtonElement && disabled.get(focused) === true) {
      const isReplace = focused === this.replaceButton || focused === this.replaceAllButton;

      (isReplace ? this.replaceInput : this.input).focus({ preventScroll: true });
    }

    for (const [button, isDisabled] of disabled) {
      button.disabled = isDisabled;
    }

    const replaceBlocker = this.currentUnchanged ? 'find.replaceUnchanged' : 'find.replaceUnavailable';
    const replaceAllBlocker = this.unchanged ? 'find.replaceUnchanged' : 'find.replaceAllUnavailable';
    const replaceHint = this.currentReplaceable ? null : replaceBlocker;
    const replaceAllHint = this.replaceable > 0 ? null : replaceAllBlocker;

    this.syncReplaceHint(this.replaceButton, 'find.replace', this.shortcuts.replace, none ? 'find.notFound' : replaceHint);
    this.syncReplaceHint(this.replaceAllButton, 'find.replaceAll', this.shortcuts.replaceAll, none ? 'find.notFound' : replaceAllHint);
  }

  /** Rebind only on change: renderResults runs on every search and resize. */
  private syncReplaceHint(button: HTMLButtonElement, labelKey: string, shortcut: string, hintKey: string | null): void {
    if (this.replaceHints.get(button) === hintKey) {
      return;
    }

    this.replaceHints.set(button, hintKey);
    this.bindTooltip(button, labelKey, shortcut, hintKey ?? undefined);
  }

  private counterText(current: number, noResults: boolean): string {
    if (this.total > 0) {
      return this.t('find.count', { current: current + 1, total: this.total });
    }

    return noResults ? this.t('find.notFound') : '';
  }

  /** With nothing found only the close is left: the other buttons have nothing to act on. */
  private syncControls(): void {
    const nothingFound = this.field.hasAttribute(ATTR.empty);
    const hide = new Map([
      [this.optionsButton, nothingFound],
      [this.previousButton, nothingFound],
      [this.nextButton, nothingFound],
      [this.replaceToggle, nothingFound || this.readOnly],
    ]);
    const focused = document.activeElement;

    // A hidden button drops focus to <body>, where Escape no longer reaches the bar.
    if (focused instanceof HTMLButtonElement && hide.get(focused) === true) {
      this.input.focus({ preventScroll: true });
    }

    for (const [button, hidden] of hide) {
      button.hidden = hidden;
    }

    // The spacers between the groups would leave a wide gap before the close.
    this.bar.querySelectorAll<HTMLElement>(`[${ATTR.divider}]`).forEach((spacer) => {
      spacer.toggleAttribute('hidden', nothingFound);
    });
  }

  /**
   * Roll the digits of the current number that changed, when only it changed.
   * The old digits live in an attribute that CSS paints, so the counter's
   * text and what it announces stay the new count.
   * @param current - zero-based index of the new current match
   * @param text - the full new counter text
   * @returns false when the count cannot roll and needs a plain redraw
   */
  private rollCounter(current: number, text: string): boolean {
    if (this.shown.current < 0 || current < 0 || this.shown.total !== this.total) {
      return false;
    }

    const marked = this.t('find.count', { current: CURRENT_MARK, total: this.total });
    const [before, after] = marked.split(CURRENT_MARK);
    const next = String(current + 1);
    const previous = String(this.shown.current + 1);

    // A locale that formats the number itself cannot be split this way.
    if (next === previous || after === undefined || before + next + after !== text) {
      return false;
    }

    const kept = next.length === previous.length
      ? [...next].findIndex((digit, index) => digit !== previous[index])
      : 0;
    const roll = build('span', {
      [ATTR.roll]: current > this.shown.current ? 'up' : 'down',
      [ATTR.rollFrom]: previous.slice(kept),
    });

    roll.textContent = next.slice(kept);
    this.counter.replaceChildren(before + next.slice(0, kept), roll, after);

    return true;
  }

  private makeIconButton(labelKey: string, icon: string, testId: string): HTMLButtonElement {
    const button = build('button', {
      type: 'button',
      [ATTR.iconButton]: '',
      'aria-label': this.t(labelKey),
      'data-blok-testid': testId,
    });

    button.innerHTML = icon;

    return button;
  }

  private makeTextButton(labelKey: string, testId: string): HTMLButtonElement {
    const button = build('button', { type: 'button', [ATTR.textButton]: '', 'data-blok-testid': testId });

    button.textContent = this.t(labelKey);

    return button;
  }

  /**
   * @param hintKey - why the button is disabled, shown under the label in place of the shortcut
   */
  private bindTooltip(element: HTMLElement, labelKey: string, shortcut?: string, hintKey?: string): void {
    const label = { text: this.t(labelKey), highlight: true };
    const lines = hintKey !== undefined
      // A segment, not a string: a string line paints its first word bright.
      ? [[label], [{ text: this.t(hintKey), highlight: false }]]
      : [shortcut === undefined
        ? [label]
        : [label, { text: '  ', highlight: false }, { text: shortcut, highlight: false, direction: 'ltr' as const }]];

    onHover(element, createTooltipContent(lines), { placement: 'bottom', delay: 400 });
  }

  /**
   * The counter appearing narrows the input without a scroll or input event,
   * so width changes re-check the haze too.
   */
  private watchInputWidth(): void {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    this.inputResize = new ResizeObserver(() => this.syncOverflow());
    this.inputResize.observe(this.input);
  }

  /** find.css hazes the input's end while text hides past it. */
  private syncOverflow(): void {
    // scrollLeft is negative in RTL, so measure from the end either way.
    const hidden = this.input.scrollWidth - this.input.clientWidth - Math.abs(this.input.scrollLeft);

    this.field.toggleAttribute(ATTR.overflow, hidden > 1);
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void
  ): void {
    const guarded = (event: HTMLElementEventMap[K]): void => {
      // Buttons keep working through the exit transition otherwise.
      if (!this.opened && type === 'click') {
        return;
      }

      handler(event);
    };

    target.addEventListener(type, guarded);
    this.listeners.push(() => target.removeEventListener(type, guarded));
  }
}
