import { isKeyboardModality } from '../../../components/utils/input-modality';
import { IconCross16 } from '../../../components/icons';
import { safeImageSrc } from '../../../components/utils/sanitize-url';
import type { DatabasePerson, PersonValue, PropertyDefinition, PropertyValue } from '../types';
import { personIdsOf } from '../property-values';
import { CellPopover, coverMinWidth } from './cell-popover';
import type { CellEditorContext, CellEditorHandle } from './types';

const listIds = { next: 0 };

/**
 * The person picker: chips for the chosen people, a search field, and the
 * host's people with the current user first. Every change commits the whole
 * list at once, as `{id}` objects.
 */
class PersonEditor implements CellEditorHandle {
  private readonly root = document.createElement('div');
  private readonly chips = document.createElement('div');
  private readonly search = document.createElement('input');
  private readonly list = document.createElement('div');
  private readonly listId = `blok-database-person-list-${++listIds.next}`;
  private readonly popover: CellPopover;
  private readonly people: DatabasePerson[];
  private selected: string[];
  private query = '';
  // notion-spec-2 §18.4: no person is highlighted on open.
  private activeIndex = -1;
  private open = true;

  constructor(
    private readonly property: PropertyDefinition,
    value: PropertyValue | undefined,
    anchor: HTMLElement,
    private readonly ctx: CellEditorContext & { people: DatabasePerson[] }
  ) {
    const me = ctx.me;

    this.people = [
      ...ctx.people.filter((p) => p.id === me),
      ...ctx.people.filter((p) => p.id !== me),
    ];
    this.selected = personIdsOf(value);

    this.root.setAttribute('data-blok-database-person-editor', '');
    this.chips.setAttribute('data-blok-database-select-chips', '');
    this.search.type = 'text';
    this.search.setAttribute('data-blok-database-person-search', '');
    this.search.setAttribute('role', 'combobox');
    this.search.setAttribute('aria-expanded', 'true');
    this.search.setAttribute('aria-controls', this.listId);
    this.search.setAttribute('aria-label', property.name);
    this.chips.appendChild(this.search);

    const hint = document.createElement('div');

    hint.setAttribute('data-blok-database-select-hint', '');
    hint.textContent = ctx.i18n.t(this.limitOne ? 'tools.database.personHintOne' : 'tools.database.personHint');
    this.list.id = this.listId;
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-multiselectable', this.limitOne ? 'false' : 'true');
    this.list.setAttribute('aria-label', property.name);
    this.root.append(this.chips, hint, this.list);

    this.search.addEventListener('input', () => {
      this.query = this.search.value;
      this.activeIndex = this.query.trim() === '' ? -1 : 0;
      this.renderList();
    });
    this.search.addEventListener('keydown', this.handleKey);
    this.root.addEventListener('mousedown', (event) => {
      if (!(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
      }
    });

    this.popover = new CellPopover({
      sheet: { title: property.name, close: ctx.i18n.t('tools.database.close') },
      anchor,
      cover: ctx.coverCell,
      content: this.root,
      minWidth: coverMinWidth(anchor, ctx.coverCell, 240),
      onEscape: () => this.finish(true),
      onDismiss: () => this.finish(false),
    });

    this.renderChips();
    this.renderList();
    this.popover.show();
    // A focused field would raise the keyboard over the sheet.
    if (!this.popover.isSheet || isKeyboardModality()) this.search.focus();
  }

  get isOpen(): boolean {
    return this.open;
  }

  close(): void {
    this.finish(true);
  }

  cancel(): void {
    this.finish(true);
  }

  private finish(closePopover: boolean): void {
    if (!this.open) return;
    this.open = false;
    if (closePopover) this.popover.close();
    this.ctx.onClose?.();
  }

  /** notion-spec-2 §18.4: a chosen person is a chip in the top field, not a row. */
  private filtered(): DatabasePerson[] {
    const needle = this.query.trim().toLowerCase();

    return this.people.filter((p) => !this.selected.includes(p.id) && (needle === '' || p.name.toLowerCase().includes(needle)));
  }

  private commit(): void {
    const value: PersonValue[] = this.selected.map((id) => ({ id }));

    this.ctx.onCommit(value);
    this.renderChips();
    this.renderList();
  }

  /** Limit "1 Person": a pick replaces every chosen person, as a relation's one-page limit does. */
  private get limitOne(): boolean {
    return this.property.person?.limit === 1;
  }

  private toggle(id: string): void {
    if (this.limitOne) {
      this.selected = this.selected.includes(id) ? [] : [id];
      this.search.value = '';
      this.query = '';
      this.commit();

      return;
    }
    if (!this.selected.includes(id) && this.ctx.maxSelections !== undefined && this.selected.length >= this.ctx.maxSelections) return;
    this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
    this.search.value = '';
    this.query = '';
    this.commit();
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    const rows = this.filtered();

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const from = this.activeIndex < 0 && step < 0 ? 0 : this.activeIndex;

      this.activeIndex = (from + step + rows.length) % rows.length;
      this.renderList();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const person = rows[this.activeIndex];

      if (person !== undefined) this.toggle(person.id);
    } else if (event.key === 'Backspace' && this.search.value === '' && this.selected.length > 0) {
      event.preventDefault();
      this.toggle(this.selected[this.selected.length - 1]);
    }
  };

  private nameOf(id: string): string {
    return this.people.find((p) => p.id === id)?.name ?? this.ctx.i18n.t('tools.database.personUnknown');
  }

  private renderChips(): void {
    this.chips.querySelectorAll('[data-blok-database-person-chip]').forEach((chip) => chip.remove());
    // notion-spec-2 §19.1: no prompt beside a chip.
    this.search.placeholder = this.selected.length > 0 ? '' : this.ctx.i18n.t('tools.database.personSearchPlaceholder');
    for (const id of this.selected) {
      const chip = document.createElement('span');
      const remove = document.createElement('button');

      chip.setAttribute('data-blok-database-person-chip', id);
      chip.append(this.avatar({ ...this.people.find((p) => p.id === id), id, name: this.nameOf(id) }), this.nameOf(id));
      remove.type = 'button';
      remove.setAttribute('data-blok-database-person-remove', '');
      remove.setAttribute('aria-label', this.ctx.i18n.t('tools.database.removeOption').replace('{option}', this.nameOf(id)));
      remove.innerHTML = IconCross16;
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        this.toggle(id);
        this.search.focus();
      });
      chip.appendChild(remove);
      this.chips.insertBefore(chip, this.search);
    }
  }

  /** The cell's avatar: the photo, or the name's first letter in a circle. */
  private avatar(person: DatabasePerson): HTMLElement {
    const src = person.avatarUrl === undefined ? null : safeImageSrc(person.avatarUrl);

    if (src !== null) {
      const img = document.createElement('img');

      img.src = src;
      img.alt = '';
      img.setAttribute('data-blok-database-person-avatar', '');

      return img;
    }
    const initial = document.createElement('span');

    initial.setAttribute('data-blok-database-person-initial', [...person.name][0] ?? '');
    initial.setAttribute('aria-hidden', 'true');

    return initial;
  }

  private renderList(): void {
    const rows = this.filtered();

    // The added row leaves, so the same index is now the next row.
    this.activeIndex = Math.min(this.activeIndex, rows.length - 1);
    this.search.removeAttribute('aria-activedescendant');

    this.list.replaceChildren(...rows.map((person, index) => {
      const row = document.createElement('div');
      const chosen = this.selected.includes(person.id);

      row.id = `${this.listId}-${index}`;
      row.setAttribute('data-blok-database-person-option', person.id);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', chosen ? 'true' : 'false');
      row.append(this.avatar(person), person.id === this.ctx.me
        ? this.ctx.i18n.t('tools.database.personYou').replace('{name}', person.name)
        : person.name);
      if (index === this.activeIndex) {
        row.setAttribute('data-active', '');
        this.search.setAttribute('aria-activedescendant', row.id);
      }
      row.addEventListener('click', () => this.toggle(person.id));

      return row;
    }));
  }
}

export const openPersonEditor = (
  property: PropertyDefinition,
  value: PropertyValue | undefined,
  anchor: HTMLElement,
  ctx: CellEditorContext
): CellEditorHandle | null => {
  const people = ctx.people;

  return people === undefined ? null : new PersonEditor(property, value, anchor, { ...ctx, people });
};
