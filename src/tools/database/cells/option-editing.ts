import { nanoid } from 'nanoid';

import { IconCheck16, IconEmojiFlag16, IconGroup16, IconTrash16, IconChevronRight16 } from '../../../components/icons';
import { startListReorder } from '../../../components/utils/list-reorder';
import { openDatabaseConfirm } from '../database-confirm-dialog';
import type { DatabaseConfirmOptions } from '../database-confirm-dialog';
import { DatabaseModel } from '../database-model';
import { positionsBetween } from '../positions';
import { statusGroupOf } from '../property-values';
import type { PropertyDefinition, SelectOption } from '../types';
import { OPTION_COLORS, optionColorLabelKey, optionColorOf, pickOptionColor } from './option-colors';
import type { OptionColor } from './option-colors';

type Translate = (key: string) => string;

/** A new option after the last one in `options`, in the next free colour. */
export const newSelectOption = (options: SelectOption[], label: string): SelectOption => ({
  id: nanoid(),
  label,
  color: pickOptionColor(options),
  position: DatabaseModel.positionBetween(options.at(-1)?.position ?? null, null),
});

/**
 * The "⋯" panel of one option: name field, Delete, then the 10 colors.
 * Shared by the select editor and the property menu's options list.
 */
export const buildOptionPanel = (option: SelectOption, handlers: {
  t: Translate;
  onRename: (label: string) => void;
  onRecolor: (color: OptionColor) => void;
  onDelete: () => void;
  /** A status option: with no colour, no colour row is checked (research/30 §10f). */
  status?: boolean;
  /** Status in Edit property: "Set as default" after Delete (research/30 §10f, shot 23). */
  onSetDefault?: () => void;
  /** Status in Edit property: "Group ›" with the option's group, after Set as default (notion-motion.md Round 56 §5). */
  group?: { label: string; onOpen: (row: HTMLElement) => void };
}): { panel: HTMLElement; name: HTMLInputElement } => {
  const { t } = handlers;
  const panel = document.createElement('div');
  const name = document.createElement('input');

  panel.setAttribute('data-blok-database-option-panel', option.id);
  name.type = 'text';
  name.value = option.label;
  name.setAttribute('data-blok-database-option-name', '');
  name.setAttribute('aria-label', t('tools.database.optionName'));
  const rename = (): void => {
    const label = name.value.trim();

    if (label !== '' && label !== option.label) {
      handlers.onRename(label);
    }
  };

  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      rename();
    }
  });
  name.addEventListener('change', rename);

  const del = document.createElement('button');

  del.type = 'button';
  del.setAttribute('data-blok-database-option-delete', '');
  del.innerHTML = IconTrash16;
  del.append(t('tools.database.optionDelete'));
  del.addEventListener('click', handlers.onDelete);
  const setDefault = document.createElement('button');

  setDefault.type = 'button';
  setDefault.setAttribute('data-blok-database-option-set-default', '');
  setDefault.innerHTML = IconEmojiFlag16;
  setDefault.append(t('tools.database.templateSetDefault'));
  setDefault.addEventListener('click', () => handlers.onSetDefault?.());

  const groupRows: HTMLElement[] = [];

  if (handlers.group !== undefined) {
    const { label, onOpen } = handlers.group;
    const group = document.createElement('button');
    const value = document.createElement('span');
    const chevron = document.createElement('span');

    group.type = 'button';
    group.setAttribute('data-blok-database-option-group', '');
    group.setAttribute('aria-haspopup', 'menu');
    group.setAttribute('aria-expanded', 'false');
    chevron.setAttribute('data-blok-database-option-group-chevron', '');
    group.innerHTML = IconGroup16;
    value.setAttribute('data-blok-database-option-group-value', '');
    value.textContent = label;
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = IconChevronRight16;
    group.append(t('tools.database.groupStatusGroup'), value, chevron);
    group.addEventListener('click', () => onOpen(group));
    groupRows.push(group);
  }

  const heading = document.createElement('div');

  heading.setAttribute('data-blok-database-option-colors-heading', '');
  heading.textContent = t('tools.database.optionColors');

  const colors = document.createElement('div');

  colors.setAttribute('role', 'menu');
  colors.setAttribute('aria-label', t('tools.database.optionColors'));
  const current = handlers.status === true && option.color === undefined ? null : optionColorOf(option);

  for (const color of OPTION_COLORS) {
    const item = document.createElement('button');

    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(color === current));
    item.setAttribute('data-blok-database-option-color', color);

    const swatch = document.createElement('span');

    swatch.setAttribute('data-blok-database-option-swatch', '');
    swatch.setAttribute('data-color', color);
    item.append(swatch, t(optionColorLabelKey(color)));
    if (color === current) {
      const check = document.createElement('span');

      check.setAttribute('data-blok-database-select-option-check', '');
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = IconCheck16;
      item.appendChild(check);
    }
    item.addEventListener('click', () => handlers.onRecolor(color));
    colors.appendChild(item);
  }

  panel.append(name, del, ...(handlers.onSetDefault === undefined ? [] : [setDefault]), ...groupRows, heading, colors);

  return { panel, name };
};

/**
 * The centred "delete this option?" confirm, Delete focused. The form's Delete option
 * (notion-motion.md Round 77 §4, Round 78 §2: a 600 title) and the cell editor's option
 * menu (Round 79 §4) show the same one.
 */
export const confirmOptionDelete = (
  t: Translate,
  placement: Pick<DatabaseConfirmOptions, 'directionSource' | 'signal' | 'container' | 'topLayer'>
): Promise<boolean> => openDatabaseConfirm({
  title: t('tools.database.optionDeleteConfirm'),
  confirmLabel: t('tools.database.optionDelete'),
  cancelLabel: t('tools.database.optionDeleteCancel'),
  destructive: true,
  focusConfirm: true,
  boldTitle: true,
  ...placement,
});

/**
 * Where a dragged option lands. `others` is the shown order without it.
 * A status option joins the group of the row above the drop (or below, at
 * the top), and its position is taken from neighbours in that group only.
 */
export const placeDroppedOption = (
  property: PropertyDefinition, others: SelectOption[], index: number, dragged: SelectOption, intoGroup?: string
): SelectOption => {
  const after = others[index - 1];
  const before = others[index];

  if (property.type !== 'status') {
    return { ...dragged, position: DatabaseModel.positionBetween(after?.position ?? null, before?.position ?? null) };
  }
  const anchor = after ?? before;
  const groupId = intoGroup ?? (anchor === undefined ? dragged.groupId : statusGroupOf(property, anchor.id)?.id);
  const inGroup = (option: SelectOption | undefined): SelectOption | undefined =>
    option !== undefined && statusGroupOf(property, option.id)?.id === groupId ? option : undefined;

  return {
    ...dragged,
    ...(groupId !== undefined ? { groupId } : {}),
    position: DatabaseModel.positionBetween(inGroup(after)?.position ?? null, inGroup(before)?.position ?? null),
  };
};

/**
 * A drop in a sorted list (Notion's db-option-reorder-while-sorted): the list
 * keeps the order it showed, with the dragged option at `index`, as fresh keys.
 * The caller turns the Sort to Manual, so the shown order holds.
 */
export const placeAsManual = (others: SelectOption[], index: number, dragged: SelectOption): SelectOption[] => {
  const order = [...others.slice(0, index), dragged, ...others.slice(index)];
  const keys = positionsBetween(null, null, order.length);

  return order.map((option, at) => ({ ...option, position: keys[at] }));
};

const HEADING_ATTR = 'data-blok-database-status-group-heading';

/**
 * Drag ⋮⋮ to reorder option rows (`[data-blok-database-select-option]`) inside `body`.
 * notion-motion.md Round 56 §7: the row follows the pointer, kept inside the list,
 * and the rows it passes slide one row over, even across a status group heading. No drop line.
 */
export class OptionDrag {
  private cancel: (() => void) | null = null;

  constructor(
    private readonly body: HTMLElement,
    private readonly shown: () => SelectOption[],
    /** `intoGroup`: the status group whose heading sits above the slot. */
    private readonly onDrop: (id: string, others: SelectOption[], index: number, intoGroup?: string) => void,
    private readonly onEnd: () => void,
    /** The attribute that names a row's option id. */
    private readonly rowAttr = 'data-blok-database-select-option'
  ) {}

  start(event: PointerEvent, id: string): void {
    const options = this.shown();
    const optionRows = options.map((option) => this.row(option.id)).filter((row): row is HTMLElement => row !== null);
    const source = this.row(id);

    if (source === null) return;
    const others = options.filter((option) => option.id !== id);
    const gap = source.parentElement === null ? 0 : Number.parseFloat(getComputedStyle(source.parentElement).rowGap) || 0;
    // research/r14-notion-db1-db2.md db-status-option-across-groups: Notion slides the status group headings like rows.
    // The first heading stays put: nothing drops above it.
    const headings = [...this.body.querySelectorAll<HTMLElement>(`[${HEADING_ATTR}]`)];
    const rows = headings.length === 0
      ? optionRows
      : [...headings.slice(1), ...optionRows].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const firstGroup = headings[0]?.getAttribute(HEADING_ATTR) ?? undefined;

    this.cancel = startListReorder(event, {
      rows,
      source,
      // One row, even across a status group heading (notion-motion.md Round 57 §4).
      pitch: source.getBoundingClientRect().height + gap,
      onDrop: (slot) => {
        if (headings.length === 0) {
          this.onDrop(id, others, slot);

          return;
        }
        const above = rows.filter((row) => row !== source).slice(0, slot);
        const heading = above.filter((row) => row.hasAttribute(HEADING_ATTR)).at(-1);

        this.onDrop(id, others, above.filter((row) => row.hasAttribute(this.rowAttr)).length, heading?.getAttribute(HEADING_ATTR) ?? firstGroup);
      },
      onEnd: () => {
        this.cancel = null;
        this.onEnd();
      },
    });
  }

  stop(): void {
    this.cancel?.();
  }

  private row(id: string): HTMLElement | null {
    return this.body.querySelector<HTMLElement>(`[${this.rowAttr}="${CSS.escape(id)}"]`);
  }
}
