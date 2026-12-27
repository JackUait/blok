import { isKeyboardModality } from '../../../components/utils/input-modality';
import { IconDatabase20, IconCross16, IconPlus16, IconMinus16, IconMenu16 } from '../../../components/icons';
import type { PropertyDefinition, PropertyValue, RelationValue } from '../types';
import { startListReorder } from '../../../components/utils/list-reorder';
import { relationIdsOf } from '../relation-values';
import { pagePlaceholderIcon } from '../page-icon';
import { CellPopover, coverMinWidth } from './cell-popover';
import type { CellEditorContext, CellEditorHandle } from './types';

const listIds = { next: 0 };
/** The create row's id in the keyboard order; no row id is empty. */
const CREATE = '';

interface Candidate {
  id: string;
  title: string;
}

/**
 * The relation picker: a search field over the related database's rows.
 * Picking a row adds or removes it; with a one-page limit it replaces the
 * row. Every change commits the whole list as `{id}` objects.
 */
class RelationEditor implements CellEditorHandle {
  private readonly root = document.createElement('div');
  private readonly search = document.createElement('input');
  private readonly list = document.createElement('div');
  private readonly listId = `blok-database-relation-list-${++listIds.next}`;
  private readonly popover: CellPopover;
  /** notion-spec-2 §21.2: makes a page in the related database; the table picker only. */
  private readonly creator: ((title: string) => string | null) | undefined;
  private readonly scope: string | undefined;
  private readonly candidates: Candidate[];
  private selected: string[];
  private query = '';
  /** By id, not index: a link regroups the rows. */
  private activeId: string | null = null;
  private open = true;
  /** The table picker's label over the list; null elsewhere. */
  private heading: HTMLElement | null = null;
  /** The table picker's ×, shown once the field holds text. */
  private clear: HTMLButtonElement | null = null;

  constructor(
    private readonly property: PropertyDefinition,
    value: PropertyValue | undefined,
    anchor: HTMLElement,
    private readonly ctx: CellEditorContext,
    given: Candidate[]
  ) {
    // A copy: a created page joins this list, never the host's.
    this.candidates = [...given];
    this.selected = relationIdsOf(value);
    this.root.setAttribute('data-blok-database-relation-editor', '');
    this.root.setAttribute('data-blok-keyboard-owner', '');
    this.search.type = 'text';
    this.search.setAttribute('data-blok-database-relation-search', '');
    this.search.setAttribute('role', 'combobox');
    this.search.setAttribute('aria-expanded', 'true');
    this.search.setAttribute('aria-controls', this.listId);
    this.search.setAttribute('aria-label', property.name);
    this.search.placeholder = ctx.i18n.t('tools.database.relationSearchPlaceholder');

    const hint = document.createElement('div');

    hint.setAttribute('data-blok-database-select-hint', '');
    hint.textContent = ctx.i18n.t(property.relation?.limit === 1 ? 'tools.database.relationHintOne' : 'tools.database.relationHint');
    this.list.id = this.listId;
    this.list.setAttribute('role', 'listbox');
    // The popover's thumb follows it and stays out of the card's rounded corners.
    this.list.setAttribute('data-blok-popover-scroller', '');
    this.list.setAttribute('aria-multiselectable', property.relation?.limit === 1 ? 'false' : 'true');
    this.list.setAttribute('aria-label', property.name);
    // The row page keeps the plain search and hint; a table cell and a form name the database.
    const scope = ctx.coverCell === 'value' ? undefined : ctx.relationScope?.(property);

    this.scope = scope;
    this.creator = ctx.coverCell === true && scope !== undefined ? ctx.relationCreator?.(property) : undefined;
    if (scope === undefined) {
      this.root.append(this.search, hint, this.list);
    } else {
      this.root.append(this.formHeader(scope), this.list);
    }

    this.search.addEventListener('input', () => this.setQuery(this.search.value));
    this.search.addEventListener('keydown', this.handleKey);
    this.root.addEventListener('mousedown', (event) => {
      if (!(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
      }
    });

    this.popover = new CellPopover({
      sheet: { title: property.name, close: ctx.i18n.t('tools.database.close'), full: true },
      anchor,
      cover: ctx.coverCell,
      content: this.root,
      // notion-spec-2 §18.3: 560 wide over a table cell.
      minWidth: coverMinWidth(anchor, ctx.coverCell, ctx.coverCell === true ? 560 : 300),
      onEscape: () => this.finish(true),
      onDismiss: () => this.finish(false),
    });

    // notion-spec-2 §19.2: the first row is highlighted on open, a linked one when any is linked.
    this.activeId = this.rows()[0]?.id ?? null;
    this.renderList();
    this.popover.show();
    // A focused field would raise the keyboard over the sheet.
    if (!this.popover.isSheet || isKeyboardModality()) this.search.focus();
  }

  /** Research/19 §3b: "Search…" with "In <database>" at its end, then "Select a page". */
  private formHeader(scope: string): HTMLElement {
    const header = document.createElement('div');
    const bar = document.createElement('div');
    const chip = document.createElement('span');
    const name = document.createElement('strong');
    const heading = document.createElement('div');
    const [before, after = ''] = this.ctx.i18n.t('tools.database.formRelationScope').split('{database}');

    if (this.ctx.coverCell !== true) {
      this.search.placeholder = this.ctx.i18n.t('tools.database.formRelationSearch');
    } else if (this.creator !== undefined) {
      this.search.placeholder = this.ctx.i18n.t('tools.database.relationLinkOrCreate');
    }
    header.setAttribute('data-blok-database-relation-head', '');
    bar.setAttribute('data-blok-database-relation-search-bar', '');
    chip.setAttribute('data-blok-database-relation-scope', '');
    name.textContent = scope;
    if (this.ctx.coverCell === true) {
      // notion-live-3/relation-editor.png: a database icon sits right before the name.
      const icon = document.createElement('span');

      icon.setAttribute('data-blok-database-relation-scope-icon', '');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = IconDatabase20;
      chip.append(before, icon, name, after);
    } else {
      chip.append(before, name, after);
    }
    heading.setAttribute('data-blok-database-relation-heading', '');
    heading.textContent = this.ctx.i18n.t('tools.database.formRelationHeading');
    bar.append(this.search, chip);
    header.append(bar, heading);
    if (this.ctx.coverCell === true) {
      this.heading = heading;
      // notion-spec-2 §21.2: a × at the input's end, before "In <database>", once something is typed.
      const clear = document.createElement('button');

      clear.type = 'button';
      clear.hidden = true;
      clear.setAttribute('data-blok-database-relation-clear', '');
      clear.setAttribute('aria-label', this.ctx.i18n.t('tools.database.searchClear'));
      clear.innerHTML = IconCross16;
      clear.addEventListener('click', () => {
        this.search.value = '';
        this.setQuery('');
        this.search.focus();
      });
      this.search.after(clear);
      this.clear = clear;
    }

    return header;
  }

  private setQuery(query: string): void {
    this.query = query;
    if (this.clear !== null) this.clear.hidden = query === '';
    this.activeId = this.rows()[0]?.id ?? (this.canCreate() ? CREATE : null);
    this.renderList();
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

  private titleOf(candidate: Candidate): string {
    return candidate.title === '' ? this.ctx.i18n.t('tools.database.relationUntitled') : candidate.title;
  }

  private filtered(): Candidate[] {
    const needle = this.query.trim().toLowerCase();

    if (needle === '') return this.candidates;
    const matches = this.candidates.filter((c) => this.titleOf(c).toLowerCase().includes(needle));

    // notion-spec-2 §22.2: in the table picker one letter keeps every page, the matches first.
    if (this.heading !== null && [...needle].length === 1) {
      return [...matches, ...this.candidates.filter((c) => !matches.includes(c))];
    }

    return matches;
  }

  /** notion-spec-2 §19.2: the table picker lists the linked pages first. */
  private rows(): Candidate[] {
    const rows = this.filtered();

    if (this.heading === null) {
      return rows;
    }
    const linked = this.selected.flatMap((id) => rows.filter((row) => row.id === id));

    return [...linked, ...rows.filter((row) => !this.selected.includes(row.id))];
  }

  private toggle(id: string): void {
    if (this.property.relation?.limit === 1) {
      this.selected = this.selected.includes(id) ? [] : [id];
    } else {
      if (!this.selected.includes(id) && this.ctx.maxSelections !== undefined && this.selected.length >= this.ctx.maxSelections) return;
      this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
    }
    const value: RelationValue[] = this.selected.map((selected) => ({ id: selected }));

    this.ctx.onCommit(value);
    this.renderList();
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    const rows = this.rows();
    const order = [...rows.map((row) => row.id), ...(this.canCreate() ? [CREATE] : [])];
    const index = rows.findIndex((row) => row.id === this.activeId);

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (order.length === 0) return;
      const at = this.activeId === null ? -1 : order.indexOf(this.activeId);

      this.activeId = order[(at + (event.key === 'ArrowDown' ? 1 : -1) + order.length) % order.length];
      this.renderList();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (this.activeId === CREATE && this.canCreate()) {
        this.create();

        return;
      }
      const row = rows[index];

      if (row === undefined) return;
      // Enter only links: the first row is highlighted on open, and Enter there must not unlink it.
      if (!this.selected.includes(row.id)) this.toggle(row.id);
      // notion-spec-2 §19.2: in the table picker, Enter on a linked page opens it.
      else if (this.heading !== null) this.openPeek(row.id);
    }
  };

  private canCreate(): boolean {
    const atMax = this.property.relation?.limit !== 1 && this.ctx.maxSelections !== undefined && this.selected.length >= this.ctx.maxSelections;

    return this.creator !== undefined && this.query.trim() !== '' && !atMax;
  }

  /** notion-spec-2 §21.2: a page titled as typed, linked at once. The picker stays open. */
  private create(): void {
    const title = this.query.trim();
    const id = this.creator?.(title) ?? null;

    if (id === null) return;
    this.candidates.push({ id, title });
    this.activeId = id;
    this.toggle(id);
  }

  /** "+ New <query> in <database icon> <database>"; "New" and "in" in the secondary ink. */
  private createRow(): HTMLElement {
    const row = document.createElement('div');
    const plus = document.createElement('span');
    const label = document.createElement('span');
    const query = document.createElement('span');
    const database = document.createElement('span');
    const icon = document.createElement('span');

    row.id = `${this.listId}-create`;
    row.setAttribute('data-blok-database-relation-create', '');
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', 'false');
    plus.setAttribute('aria-hidden', 'true');
    plus.innerHTML = IconPlus16;
    query.setAttribute('data-blok-database-relation-create-query', '');
    query.textContent = this.query.trim();
    icon.setAttribute('data-blok-database-relation-scope-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconDatabase20;
    database.setAttribute('data-blok-database-relation-create-database', '');
    database.textContent = this.scope ?? '';
    label.setAttribute('data-blok-database-relation-create-label', '');
    this.ctx.i18n.t('tools.database.relationNewIn').split(/(\{page\}|\{database\})/).forEach((part) => {
      if (part === '{page}') label.append(query);
      else if (part === '{database}') label.append(icon, database);
      else if (part !== '') label.append(part);
    });
    row.append(plus, label);
    if (this.activeId === CREATE) {
      row.setAttribute('data-active', '');
      this.search.setAttribute('aria-activedescendant', row.id);
    }
    row.addEventListener('click', () => this.create());

    return row;
  }

  /**
   * notion-spec-2 §19.2: a centred peek opens over the picker, which stays
   * open under it. The hold must start before the peek takes focus.
   */
  private openPeek(rowId: string): void {
    const release = this.popover.hold();
    const opened = this.ctx.openRelated?.(this.property, rowId, {
      mode: 'center',
      // notion-spec-2 §20.12: focus stays on the page; the picker's Escape works from there.
      onClose: release,
    });

    if (opened !== true) release();
  }

  private startReorder(event: PointerEvent, source: HTMLElement): void {
    const rows = [...this.list.querySelectorAll<HTMLElement>('[data-blok-database-relation-option][aria-selected="true"]')];

    startListReorder(event, {
      rows,
      source,
      onDrop: (index) => {
        const id = source.getAttribute('data-blok-database-relation-option') ?? '';
        const shown = rows.filter((row) => row !== source).map((row) => row.getAttribute('data-blok-database-relation-option') ?? '');
        const rest = this.selected.filter((other) => other !== id);
        // A search can hide linked pages: place it among the shown ones and keep the hidden ones where they were.
        const beforeId = shown[index];
        const at = beforeId === undefined ? rest.indexOf(shown.at(-1) ?? '') + 1 : rest.indexOf(beforeId);

        this.selected = [...rest.slice(0, at), id, ...rest.slice(at)];
        this.ctx.onCommit(this.selected.map((id) => ({ id })));
        this.renderList();
      },
    });
  }

  private renderList(): void {
    const rows = this.rows();
    const linked = rows.filter((row) => this.selected.includes(row.id)).length;

    this.search.removeAttribute('aria-activedescendant');
    if (this.heading !== null) {
      this.heading.textContent = linked === 0
        ? this.ctx.i18n.t('tools.database.formRelationHeading')
        : this.ctx.i18n.t('tools.database.tableSelectedCount').replace('{count}', String(linked));
      // notion-spec-2 §21.2: a query with no match reads "No results".
      if (rows.length === 0 && this.query.trim() !== '') {
        this.heading.textContent = this.ctx.i18n.t('tools.database.relationNoResults');
      }
    }

    const items: HTMLElement[] = rows.map((candidate, index) => {
      const row = document.createElement('div');
      const chosen = this.selected.includes(candidate.id);

      row.id = `${this.listId}-${index}`;
      row.setAttribute('data-blok-database-relation-option', candidate.id);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', chosen ? 'true' : 'false');
      const title = document.createElement('span');

      title.setAttribute('data-blok-database-relation-option-title', '');
      title.textContent = this.titleOf(candidate);
      // Notion (dnd lab, db-relation-value-reorder): every linked page leads with a ⋮⋮, and drags from it only.
      if (this.heading !== null && chosen) {
        const handle = document.createElement('span');

        handle.setAttribute('data-blok-database-relation-handle', '');
        handle.setAttribute('aria-hidden', 'true');
        handle.innerHTML = IconMenu16;
        if (this.selected.length > 1) handle.addEventListener('pointerdown', (event) => this.startReorder(event, row));
        // A press on the handle never unlinks the page.
        handle.addEventListener('click', (event) => event.stopPropagation());
        row.appendChild(handle);
      }
      row.append(pagePlaceholderIcon(), title);
      if (this.heading !== null) {
        // notion-spec-2 §19.15: "+" links, "−" unlinks; a click on it is the row's click.
        const toggle = document.createElement('span');

        toggle.setAttribute('data-blok-database-relation-toggle', chosen ? 'remove' : 'add');
        toggle.setAttribute('aria-hidden', 'true');
        toggle.innerHTML = chosen ? IconMinus16 : IconPlus16;
        row.appendChild(toggle);
      }
      if (candidate.id === this.activeId) {
        row.setAttribute('data-active', '');
        this.search.setAttribute('aria-activedescendant', row.id);
      }
      row.addEventListener('click', () => this.toggle(candidate.id));

      return row;
    });

    if (this.heading !== null && linked > 0 && linked < rows.length) {
      const more = document.createElement('div');

      more.setAttribute('data-blok-database-relation-heading', '');
      more.setAttribute('role', 'presentation');
      more.textContent = this.ctx.i18n.t('tools.database.relationSelectMore');
      items.splice(linked, 0, more);
    }
    if (this.canCreate()) {
      if (rows.length > 0) {
        const divider = document.createElement('div');

        divider.setAttribute('data-blok-database-relation-divider', '');
        divider.setAttribute('role', 'presentation');
        items.push(divider);
      }
      items.push(this.createRow());
    }
    this.list.replaceChildren(...items);
  }
}

const CLOSED: CellEditorHandle = { isOpen: false, close: () => undefined, cancel: () => undefined };

export const openRelationEditor = (
  property: PropertyDefinition,
  value: PropertyValue | undefined,
  anchor: HTMLElement,
  ctx: CellEditorContext
): CellEditorHandle => {
  const candidates = ctx.relationCandidates?.(property);

  return candidates === undefined ? CLOSED : new RelationEditor(property, value, anchor, ctx, candidates);
};
