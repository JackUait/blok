import { ScrollThumb } from '../../components/utils/scroll-thumb';
import { IconEmojiSmile20, IconGlobe20, IconHelp16, IconSearch16 } from '../../components/icons';
import { overlayMountFor, promoteToTopLayer, removeFromTopLayer } from '../../components/utils/top-layer';
import { LateEmojiPicker } from '../../components/shared/late-emoji-picker';
import { onHover } from '../../components/utils/tooltip';
import { syncPortalDirection } from '../../components/utils/portal-direction';
import { markEscapeConsumed } from '../../components/utils/consumed-escape';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import type { I18n } from '../../../types';
import type { PropertyType } from './types';
import { addablePropertyTypes, headerPickerTypes, propertyTypeMeta } from './database-property-types';
import { dbMenuWidthPx } from './database-menu-width';
import {
  createPositionTracker,
  positionFixedAnchored,
  type PositionTracker,
} from '../../components/utils/popover/anchored-position';

/** Top margin; it matches the CSS max-height margin. Notion's is unmeasured. */
const VIEWPORT_MARGIN = 12;
/** Every row the arrows walk, top to bottom. */
/** notion-motion.md Round 28 §3 (r28-addprop.raw): the header grid's rules sit before these types. */
const GRID_GROUP_STARTS: readonly PropertyType[] = ['relation', 'createdTime'];

/**
 * Where each shown type sits in the two-column grid: a shown rule starts a new line at the first column.
 * AI rows (before `typeStart`) get no cell.
 */
const gridCells = (shown: HTMLElement[], typeStart: number): Array<{ line: number; column: number } | undefined> => {
  const place = { line: -1, column: 1 };

  return shown.map((row, index) => {
    if (index < typeStart) return undefined;
    const rule = row.previousElementSibling;
    const parted = rule instanceof HTMLElement && rule.hasAttribute('data-blok-database-property-type-rule') && !rule.hidden;

    if (parted || place.column === 1) {
      place.line += 1;
      place.column = 0;
    } else {
      place.column = 1;
    }

    return { line: place.line, column: place.column };
  });
};

const ROWS = '[data-blok-database-property-autofill-option], [data-blok-database-property-type-option]';
/** The type row the arrows are on. */
const OPTION_ACTIVE = 'data-blok-database-property-type-option-active';
/** notion-spec-2 §18.5 measured these two. */
const VIEWPORT_BOTTOM_MARGIN = 11;
/** notion-motion.md Round 34 §6: the header "+" menu, fitting neither side, ends 12.3 above the window. */
const NAME_OVER_ANCHOR_BOTTOM_MARGIN = 12.3;
const ABOVE_GAP = 1;
/** Set on the header "+" while its menu is open (notion-motion.md Round 44 §3). */
const SLOT = 'data-blok-database-property-type-slot';
/** notion-motion.md Round 44 §3, Round 34 §6: the header "+" menu starts 11 left of its name row. */
const NAME_INSET = 11;
/** Notion's gap below the button is unmeasured. */
const BELOW_GAP = 4;
/**
 * Each type row's "?" hint, with Notion's texts (notion-motion.md Round 26 §5, Round 27 §1, Round 28 §3).
 * Notion has no Verification.
 */
const TYPE_HELP: Partial<Record<PropertyType, string>> = {
  text: 'tools.database.propertyTypeHelpText',
  number: 'tools.database.propertyTypeHelpNumber',
  select: 'tools.database.propertyTypeHelpSelect',
  multiSelect: 'tools.database.propertyTypeHelpMultiSelect',
  status: 'tools.database.propertyTypeHelpStatus',
  date: 'tools.database.propertyTypeHelpDate',
  person: 'tools.database.propertyTypeHelpPerson',
  files: 'tools.database.propertyTypeHelpFiles',
  checkbox: 'tools.database.propertyTypeHelpCheckbox',
  url: 'tools.database.propertyTypeHelpUrl',
  email: 'tools.database.propertyTypeHelpEmail',
  phone: 'tools.database.propertyTypeHelpPhone',
  formula: 'tools.database.propertyTypeHelpFormula',
  relation: 'tools.database.propertyTypeHelpRelation',
  rollup: 'tools.database.propertyTypeHelpRollup',
  createdTime: 'tools.database.propertyTypeHelpCreatedTime',
  createdBy: 'tools.database.propertyTypeHelpCreatedBy',
  lastEditedTime: 'tools.database.propertyTypeHelpLastEditedTime',
  lastEditedBy: 'tools.database.propertyTypeHelpLastEditedBy',
  button: 'tools.database.propertyTypeHelpButton',
  place: 'tools.database.propertyTypeHelpPlace',
  uniqueId: 'tools.database.propertyTypeHelpUniqueId',
};
/** Past the 200ms close motion. */
const CLOSE_FALLBACK_MS = 300;

export interface PropertyTypePopoverOptions {
  /** `name` is the name field's text, '' without the field. `icon` is the emoji from Select icon, if one was picked. */
  onSelect: (type: PropertyType, name: string, icon?: string) => void;
  i18n?: I18n;
  /** Offer Person: the host gave a people directory. */
  hasPeople?: boolean;
  /** Show Notion's "Property name" field above the types. */
  withNameField?: boolean;
  /** The host has AI Autofill: Summarize and Translate head the list. `name` as in onSelect. */
  onAutofill?: (mode: 'summary' | 'translate', name: string) => void;
  /**
   * 'grid': the table header "+" picker, two columns under "Select type" (research/08, research/12 §1).
   * 'list' (default): the row page's one column under "Type" (notion-spec-2 §18.5).
   */
  layout?: 'list' | 'grid';
  /** notion-spec-2 §19.11: the name box sits over `anchor`, in the header cell, and the grid opens under it. */
  nameOverAnchor?: boolean;
}

export class DatabasePropertyTypePopover {
  private readonly onSelect: (type: PropertyType, name: string, icon?: string) => void;
  private readonly i18n: I18n | undefined;
  private readonly hasPeople: boolean;
  private readonly withNameField: boolean;
  private readonly onAutofill: PropertyTypePopoverOptions['onAutofill'];
  private readonly grid: boolean;
  private readonly nameOverAnchor: boolean;
  private popoverEl: HTMLElement | null = null;
  private boundOutsideClick: ((e: MouseEvent) => void) | null = null;
  private positionTracker: PositionTracker | null = null;
  /** Removes a menu still playing its close motion. */
  private fading: (() => void) | null = null;
  /** The header "+" Select icon pick, given to the new property. */
  private icon: string | undefined;
  private emojiPicker: LateEmojiPicker | null = null;
  /** The picker's own top-layer host, shown after the menu so it paints above it. */
  private pickerLayer: HTMLElement | null = null;
  /** The header "+" while its name box sits over it: database.css widens it into the new column's slot. */
  private slot: HTMLElement | null = null;

  constructor(options: PropertyTypePopoverOptions) {
    this.onSelect = options.onSelect;
    this.i18n = options.i18n;
    this.hasPeople = options.hasPeople === true;
    this.withNameField = options.withNameField === true;
    this.onAutofill = options.onAutofill;
    this.grid = options.layout === 'grid';
    this.nameOverAnchor = options.nameOverAnchor === true;
  }

  get isOpen(): boolean {
    return this.popoverEl !== null;
  }

  open(anchor: HTMLElement): void {
    this.close();
    this.fading?.();

    const popover = document.createElement('div');
    popover.setAttribute('data-blok-popover', '');
    popover.setAttribute('data-blok-popover-opened', '');
    popover.setAttribute('data-blok-database-property-type-popover', '');
    if (this.grid) popover.setAttribute('data-blok-database-property-type-layout', 'grid');
    if (this.nameOverAnchor) popover.setAttribute('data-blok-database-property-type-name-over-anchor', '');
    popover.style.zIndex = '1000';
    popover.style.width = dbMenuWidthPx(this.grid ? 'db-property-type-picker' : 'db-peek-add-property', this.i18n);
    // Blok's editor keydown would blur the field on Escape instead of closing the menu.
    popover.setAttribute(DATA_ATTR.keyboardOwner, '');
    // One Escape closes the menu only; the mark keeps the peek under it open.
    popover.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      markEscapeConsumed(e);
      this.close(true);
      anchor.focus({ preventScroll: true });
    });

    const nameField = this.withNameField ? document.createElement('input') : null;
    // Inside the menu's root, so outside clicks, keys and cleanup cover it too.
    const header = document.createElement('div');

    this.icon = undefined;
    if (nameField !== null) {
      header.setAttribute('data-blok-database-property-type-header', '');
      // notion-motion.md Round 44 §3: the header "+" name box starts with "Select icon"; the row page's keeps the Text glyph.
      header.appendChild(this.nameOverAnchor ? this.iconButton(nameField) : this.typeGlyph());
      nameField.type = 'text';
      nameField.setAttribute('data-blok-database-property-name-input', '');
      nameField.setAttribute('data-blok-field', 'text');
      // research/14 §1: the header "+" field reads "Type property name…".
      const placeholderKey = this.grid ? 'tools.database.propertyNamePlaceholder' : 'tools.database.propertyName';

      nameField.placeholder = this.i18n?.t(placeholderKey) ?? placeholderKey;
      nameField.setAttribute('aria-label', this.i18n?.t('tools.database.propertyName') ?? 'tools.database.propertyName');
      header.appendChild(nameField);
      // notion-spec-2 §18.5: a typed name then Enter makes Text, so typing drops any highlight and Enter never starts a highlighted row.
      nameField.addEventListener('input', () => {
        popover.querySelectorAll(`[${OPTION_ACTIVE}]`).forEach((row) => row.removeAttribute(OPTION_ACTIVE));
      });
      popover.appendChild(header);
    }

    // The name field stays put; only the types scroll (feel/findings-table T12).
    const body = document.createElement('div');
    const grid = document.createElement('div');

    body.setAttribute('data-blok-database-property-type-body', '');
    grid.setAttribute('data-blok-database-property-type-grid', '');

    const heading = this.typeListHeading(grid);
    const onAutofill = this.onAutofill;

    if (onAutofill !== undefined) {
      body.appendChild(this.autofillSection((mode) => {
        onAutofill(mode, nameField?.value.trim() ?? '');
        this.close();
      }));
    }
    body.append(heading, grid);
    popover.appendChild(body);
    // The native bar would run into the card's round corners.
    new ScrollThumb({ host: popover, scroller: body });

    for (const type of this.grid ? headerPickerTypes(this.hasPeople) : addablePropertyTypes(this.hasPeople)) {
      if (this.grid && GRID_GROUP_STARTS.includes(type)) {
        const rule = document.createElement('div');

        rule.setAttribute('data-blok-database-property-type-rule', '');
        grid.appendChild(rule);
      }
      const meta = propertyTypeMeta(type);
      const item = document.createElement('div');
      item.setAttribute('data-blok-database-property-type-option', type);

      const iconEl = document.createElement('div');
      iconEl.setAttribute('data-blok-database-property-type-option-icon', '');
      iconEl.innerHTML = meta.icon;
      item.appendChild(iconEl);

      const label = document.createElement('span');
      label.setAttribute('data-blok-database-property-type-label', '');
      label.textContent = this.i18n?.t(meta.labelKey) ?? meta.labelKey;
      item.appendChild(label);

      const helpKey = TYPE_HELP[type];

      if (helpKey !== undefined) {
        const help = document.createElement('span');

        help.setAttribute('data-blok-database-property-type-help', '');
        help.setAttribute('aria-hidden', 'true');
        help.innerHTML = IconHelp16;
        const text = document.createElement('div');

        // notion-motion.md Round 28 §3: Notion's box is `text-align: start`; the shared tooltip centres.
        text.className = 'text-start';
        text.textContent = this.i18n?.t(helpKey) ?? helpKey;
        // notion-motion.md Round 27 §1: 6 right of the "?".
        onHover(help, text, { placement: 'right' });
        item.appendChild(help);
      }

      item.addEventListener('click', () => {
        this.select(type, nameField?.value.trim() ?? '');
        this.close();
      });

      grid.appendChild(item);
    }

    popover.addEventListener('keydown', (e) => this.onKey(e, body, nameField));

    // Inside a top-layer panel (a peek, the layout builder): on body the panel covers the menu, and a modal's focus trap takes the name field.
    overlayMountFor(anchor).appendChild(popover);
    if (this.nameOverAnchor) {
      this.slot = anchor;
      anchor.setAttribute(SLOT, '');
    }
    // The side is picked once: a search shrinks the menu and it keeps its bottom (notion-spec-2 §18.5).
    const picked: { side?: 'below' | 'above' | 'cover' } = {};
    const reposition = (): void => {
      positionFixedAnchored(popover, anchor, { side: 'bottom', offset: BELOW_GAP });
      // notion-spec-2 §18.5: above, the bottom sits 1px over the button; fitting neither side, it covers the button, bottom pinned 11px up.
      const { top, bottom } = anchor.getBoundingClientRect();
      const height = popover.offsetHeight;
      const bottomLimit = window.innerHeight - (this.nameOverAnchor ? NAME_OVER_ANCHOR_BOTTOM_MARGIN : VIEWPORT_BOTTOM_MARGIN);
      const fitsAbove = top - ABOVE_GAP - height >= VIEWPORT_MARGIN;

      const away = fitsAbove ? 'above' : 'cover';

      picked.side ??= bottom + BELOW_GAP + height <= bottomLimit ? 'below' : away;
      const below = picked.side === 'below';
      const above = picked.side === 'above';
      // Room is kept above the menu for a name row that rides up with it.
      const covering = Math.max(VIEWPORT_MARGIN + (this.nameOverAnchor ? header.offsetHeight : 0), bottomLimit - height);
      const awayTop = above ? top - ABOVE_GAP - height : covering;

      popover.style.top = `${below ? bottom + BELOW_GAP : awayTop}px`;
      popover.setAttribute('data-side', above ? 'top' : 'bottom');
      if (this.nameOverAnchor) {
        const box = anchor.getBoundingClientRect();
        // notion-motion.md Round 44 §3: the name row stays at the "+" and the menu starts 11 left of it.
        // Pushed in from the window's right it ends 12 from the window; Notion was never read that far right.
        const edge = window.innerWidth - VIEWPORT_MARGIN - popover.offsetWidth;

        popover.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(box.left - NAME_INSET, edge))}px`;
        // notion-motion.md Round 34 §6: fitting neither side, the name row rides up with the menu, on its top.
        header.style.top = picked.side === 'cover' ? `${-header.offsetHeight}px` : `${box.top - parseFloat(popover.style.top)}px`;
        const room = Math.max(0, popover.offsetWidth - header.offsetWidth);

        header.style.left = `${Math.min(Math.max(0, box.left - parseFloat(popover.style.left)), room)}px`;
      }
    };

    // The anchor mirrors with the editor, so a flip re-places the menu.
    syncPortalDirection(popover, { source: anchor, onResync: reposition });
    this.popoverEl = popover;

    reposition();
    // The drawer slides in with a transform, carrying the anchor along.
    this.positionTracker = createPositionTracker(popover, reposition, anchor);
    this.positionTracker.attach();

    this.boundOutsideClick = (e: MouseEvent): void => {
      const target = e.target as HTMLElement;
      const inPicker = this.pickerLayer?.contains(target) === true;

      if (!popover.contains(target) && !anchor.contains(target) && !inPicker) {
        // Notion's fade is measured on Escape only (notion-spec-2 §19.22).
        this.close(true);
      }
    };

    // pointerdown, not mousedown: drag handles prevent pointerdown, so no mousedown follows a press on them.
    document.addEventListener('pointerdown', this.boundOutsideClick);
    nameField?.focus();
    // notion-spec-2 §19.11: the grid opens with its first row highlighted.
    if (this.grid) body.querySelector(ROWS)?.setAttribute(OPTION_ACTIVE, '');
  }

  /**
   * notion-spec-2 §18.5, §19.8: arrows walk the menu from its top (AI Autofill rows, then the shown types) and Enter takes the highlighted row at once.
   * With none highlighted, a typed name then Enter makes a Text property; on an empty name it is unmeasured, so it does nothing.
   */
  private onKey(e: KeyboardEvent, body: HTMLElement, nameField: HTMLInputElement | null): void {
    if (e.isComposing) return;
    const shown = [...body.querySelectorAll<HTMLElement>(ROWS)].filter((option) => !option.hidden);
    const current = shown.findIndex((option) => option.hasAttribute(OPTION_ACTIVE));
    const name = nameField?.value.trim() ?? '';
    const next = this.step(e.key, shown, current);

    if (next !== null) {
      e.preventDefault();
      shown[current]?.removeAttribute(OPTION_ACTIVE);
      shown[next]?.setAttribute(OPTION_ACTIVE, '');
      shown[next]?.scrollIntoView({ block: 'nearest' });

      return;
    }
    if (e.key !== 'Enter') return;
    const highlighted = shown[current];

    // Notion's Enter on a highlighted AI row is unmeasured; it takes the row as a click does.
    if (highlighted?.hasAttribute('data-blok-database-property-autofill-option')) {
      e.preventDefault();
      highlighted.click();

      return;
    }
    const type = highlighted?.getAttribute('data-blok-database-property-type-option') as PropertyType | undefined;

    if (type === undefined && (e.target !== nameField || name === '')) return;
    e.preventDefault();
    this.select(type ?? 'text', name);
    this.close();
  }

  /**
   * The row an arrow moves to, or null when the key is not a move.
   * The grid's types sit two to a row (notion-spec-2 §19.11): Down and Up keep the column, Left and Right switch it.
   */
  private step(key: string, shown: HTMLElement[], current: number): number | null {
    const last = shown.length - 1;

    if (!this.grid) {
      if (key === 'ArrowDown') return Math.min(current + 1, last);

      return key === 'ArrowUp' ? Math.max(current - 1, 0) : null;
    }
    // The AI rows come first, one per row.
    const firstType = shown.findIndex((row) => row.hasAttribute('data-blok-database-property-type-option'));
    const typeStart = firstType === -1 ? shown.length : firstType;
    const inTypes = current >= typeStart;
    const cells = gridCells(shown, typeStart);
    const at = cells[current];
    const find = (line: number, column: number): number => cells.findIndex((cell) => cell?.line === line && cell.column === column);
    // A rule can leave a group's last row with one cell: the move then lands on that cell.
    const onLine = (line: number, column: number): number => {
      const same = find(line, column);

      return same === -1 ? find(line, 0) : same;
    };

    if (key === 'ArrowDown') {
      if (!inTypes || at === undefined) return Math.min(current + 1, last);
      const below = onLine(at.line + 1, at.column);

      return below === -1 ? current : below;
    }
    if (key === 'ArrowUp') {
      if (!inTypes || at === undefined) return Math.max(current - 1, 0);
      if (at.line > 0) return onLine(at.line - 1, at.column);

      // The first row of types goes up to the last AI row.
      return typeStart > 0 ? typeStart - 1 : current;
    }
    // Off the types, Left and Right stay the name field's caret keys.
    if ((key !== 'ArrowLeft' && key !== 'ArrowRight') || !inTypes || at === undefined) return null;
    const other = find(at.line, 1 - at.column);

    return other === -1 ? current : other;
  }

  private typeListHeading(grid: HTMLElement): HTMLElement {
    // notion-motion.md Round 44 §3: in both layouts the label stays and the field opens under it.
    const t = (key: string): string => {
      const shown = this.grid && key === 'tools.database.propertyTypeListHeading' ? 'tools.database.formSelectType' : key;

      return this.i18n?.t(shown) ?? shown;
    };

    const heading = typeSearchHeading(t, (query) => {
      for (const option of grid.querySelectorAll<HTMLElement>('[data-blok-database-property-type-option]')) {
        option.hidden = !(option.textContent ?? '').toLowerCase().includes(query);
        option.removeAttribute(OPTION_ACTIVE);
      }
      // A search shows one flat list of matches.
      for (const rule of grid.querySelectorAll<HTMLElement>('[data-blok-database-property-type-rule]')) rule.hidden = query !== '';
    }, true);

    // notion-spec-2 §19.8: opening "Search types" drops the highlight, so the next ArrowDown starts at the menu's top.
    heading.querySelector('[data-blok-database-property-type-search]')?.addEventListener('click', () => {
      heading.closest('[data-blok-database-property-type-popover]')?.querySelectorAll(`[${OPTION_ACTIVE}]`).forEach((row) => row.removeAttribute(OPTION_ACTIVE));
    });

    return heading;
  }

  /** Notion's "AI Autofill" rows: a glyph, the preset's name and a gray "Basic" tag. */
  private autofillSection(pick: (mode: 'summary' | 'translate') => void): HTMLElement {
    const t = (key: string): string => this.i18n?.t(key) ?? key;
    const section = document.createElement('div');
    const heading = document.createElement('div');

    heading.setAttribute('data-blok-database-property-type-heading', '');
    heading.textContent = t('tools.database.aiAutofill');
    section.appendChild(heading);
    const presets = [
      // Notion draws Summarize with the same lines as Text.
      { mode: 'summary', icon: propertyTypeMeta('text').icon, labelKey: 'tools.database.aiAutofillSummarize' },
      { mode: 'translate', icon: IconGlobe20, labelKey: 'tools.database.aiAutofillTranslate' },
    ] as const;

    for (const preset of presets) {
      const item = document.createElement('div');
      const iconEl = document.createElement('div');
      const label = document.createElement('span');
      const tag = document.createElement('span');

      item.setAttribute('data-blok-database-property-autofill-option', preset.mode);
      iconEl.setAttribute('data-blok-database-property-type-option-icon', '');
      iconEl.innerHTML = preset.icon;
      label.textContent = t(preset.labelKey);
      tag.setAttribute('data-blok-database-property-autofill-tag', '');
      tag.textContent = t('tools.database.aiAutofillBasic');
      item.append(iconEl, label, tag);
      item.addEventListener('click', () => pick(preset.mode));
      section.appendChild(item);
    }
    const rule = document.createElement('div');

    // notion-motion.md Round 41 Part A: a line closes the AI rows.
    rule.setAttribute('data-blok-database-property-autofill-rule', '');
    section.appendChild(rule);

    return section;
  }

  /**
   * `animate`: notion-spec-2 §19.22, the open plays in reverse before the menu leaves.
   * A pick removes it at once: the property's own panel takes its place.
   */
  close(animate = false): void {
    const popover = this.popoverEl;

    this.popoverEl = null;
    this.closePicker();
    this.slot?.removeAttribute(SLOT);
    this.slot = null;
    this.positionTracker?.detach();
    this.positionTracker = null;
    if (this.boundOutsideClick !== null) {
      document.removeEventListener('pointerdown', this.boundOutsideClick);
      this.boundOutsideClick = null;
    }
    if (popover === null) return;
    if (!animate) {
      popover.remove();

      return;
    }
    // Closed for every purpose but paint: no keys, clicks or focus while it fades.
    popover.removeAttribute('data-blok-popover-opened');
    popover.setAttribute('data-blok-closing', '');
    popover.setAttribute('inert', '');
    if (document.activeElement instanceof HTMLElement && popover.contains(document.activeElement)) document.activeElement.blur();
    // No running animation (jsdom, reduced motion): nothing to wait for.
    const animations = popover.getAnimations?.() ?? [];

    if (animations.length === 0) {
      popover.remove();

      return;
    }
    const remove = (): void => {
      window.clearTimeout(timer);
      popover.remove();
      if (this.fading === remove) this.fading = null;
    };
    // A cancelled animation never settles.
    const timer = window.setTimeout(remove, CLOSE_FALLBACK_MS);

    this.fading = remove;
    void Promise.all(animations.map((animation) => animation.finished)).then(remove, remove);
  }

  destroy(): void {
    this.close();
    this.fading?.();
    this.emojiPicker?.destroy();
    this.emojiPicker = null;
    this.pickerLayer?.remove();
    this.pickerLayer = null;
  }

  /** The icon goes along only when one was picked. */
  private select(type: PropertyType, name: string): void {
    if (this.icon === undefined) this.onSelect(type, name);
    else this.onSelect(type, name, this.icon);
  }

  private closePicker(): void {
    this.emojiPicker?.close();
    if (this.pickerLayer !== null) removeFromTopLayer(this.pickerLayer);
  }

  /** A new property starts as Text. */
  private typeGlyph(): HTMLElement {
    const glyph = document.createElement('div');

    glyph.setAttribute('data-blok-database-property-type-glyph', '');
    glyph.innerHTML = propertyTypeMeta('text').icon;

    return glyph;
  }

  /** Notion's "Select icon": an emoji picker whose pick goes to the new property. */
  private iconButton(nameField: HTMLInputElement): HTMLElement {
    const button = document.createElement('button');
    const label = this.i18n?.t('tools.database.propertyIcon') ?? 'tools.database.propertyIcon';
    const paint = (icon: string | undefined): void => {
      this.icon = icon;
      if (icon === undefined) button.innerHTML = IconEmojiSmile20;
      else button.textContent = icon;
    };
    const handlers = { onSelect: (native: string): void => paint(native), onRemove: (): void => paint(undefined) };

    button.type = 'button';
    button.setAttribute('data-blok-database-property-type-icon-button', '');
    button.setAttribute('aria-label', label);
    paint(undefined);
    button.addEventListener('click', () => {
      if (this.i18n === undefined) return;
      this.emojiPicker ??= new LateEmojiPicker({ i18n: this.i18n, locale: this.i18n.getLocale() });
      // The picker gives focus back to what held it when it opened. Notion's focus after a pick is unmeasured.
      nameField.focus({ preventScroll: true });
      this.emojiPicker.open(button, undefined, {
        ...handlers,
        current: this.icon ?? '',
        mount: (element) => {
          const layer = this.pickerLayer ?? document.createElement('div');

          this.pickerLayer = layer;
          if (!layer.isConnected) document.body.appendChild(layer);
          if (!layer.contains(element)) layer.appendChild(element);
          // The top layer paints in show order: shown again, it lands above the menu.
          removeFromTopLayer(layer);
          promoteToTopLayer(layer);
        },
      });
    });

    return button;
  }
}

/**
 * Notion's "Type 🔍": the magnifier turns the heading into a field, or with `below`
 * adds the field under the heading (notion-spec-2 §18.5). `filter` gets
 * its text, trimmed and lower case, on each change.
 */
export const typeSearchHeading = (t: (key: string) => string, filter: (query: string) => void, below = false): HTMLElement => {
  const heading = document.createElement('div');
  const label = document.createElement('span');
  const search = document.createElement('button');

  heading.setAttribute('data-blok-database-property-type-heading', '');
  heading.setAttribute('data-blok-database-property-type-list-heading', '');
  label.textContent = t('tools.database.propertyTypeListHeading');
  search.type = 'button';
  search.setAttribute('data-blok-database-property-type-search', '');
  search.setAttribute('aria-label', t('tools.database.csvSearchTypes'));
  search.innerHTML = IconSearch16;
  heading.append(label, search);
  search.addEventListener('click', () => {
    const open = heading.nextElementSibling;

    if (open instanceof HTMLInputElement && open.hasAttribute('data-blok-database-property-type-search-input')) {
      open.focus();

      return;
    }
    const field = document.createElement('input');

    field.type = 'text';
    field.setAttribute('data-blok-database-property-type-search-input', '');
    field.setAttribute('data-blok-field', 'text');
    field.setAttribute('aria-label', t('tools.database.csvSearchTypes'));
    field.placeholder = t('tools.database.csvSearchTypes');
    field.addEventListener('input', () => filter(field.value.trim().toLowerCase()));
    if (below) heading.after(field);
    else heading.replaceChildren(field);
    field.focus();
  });

  return heading;
};
