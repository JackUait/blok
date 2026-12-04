import { menuWidthPx } from '../../components/utils/popover/menu-width';
import type { I18n } from '../../../types';
import { IconUTurnLeft20, IconCheck16, IconChevronDown16, IconCopy16, IconCross16, IconPageEmpty16, IconCheckbox16, IconHash16 } from '../../components/icons';
import { propertyTypeMeta } from './database-property-types';
import { FormulaField, paintFormulaInto, renderFormulaInto } from './database-formula-field';
import { CellPopover } from './cells/cell-popover';
import { FORMULA_FUNCTION_GROUPS, FORMULA_HELP, FORMULA_OPERATORS, FORMULA_VALUES, fitsAfter, propertyExamples, quote } from './database-formula-catalog';
import { formatFormulaForDisplay, formulaErrorKey, serializeFormula } from './formula';
import type { FormulaExample } from './database-formula-catalog';
import type { CompileResult, FormulaType } from './formula';
import type { PropertyDefinition } from './types';

export interface FormulaEditorOptions {
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  /** The formula property being edited. */
  property: PropertyDefinition;
  /** This database's schema, for names. */
  schema: PropertyDefinition[];
  /** Schemas of related databases, for `current.prop()` names. */
  relatedSchema?: PropertyDefinition[];
  /** Compiles against the database, cycles and depth included. */
  compile: (source: string) => CompileResult;
  /** The result for one row, as text, or null when there is no row to show. */
  preview?: (source: string, rowId?: string) => string | null;
  /** The rows "Preview with" can pick, in the view's order. */
  previewRows?: ReadonlyArray<{ id: string; title: string }>;
  /** The row the preview starts with. Defaults to the first. */
  previewRowId?: string;
  /** The stored form, property names replaced by ids. */
  onSave: (stored: string) => void;
  onClose?: () => void;
}

export interface FormulaEditorHandle {
  close(): void;
}

interface Reference {
  name: string;
  label: string;
  insert: string;
  kind: 'property' | 'function';
  /** The glyph: a property's type, or an operator's result. */
  icon?: { kind: string; svg: string };
  /** The help pane's line under the name. */
  description?: string;
  examples?: readonly FormulaExample[];
}

/**
 * notion-spec-2 §18.3 "Type: unknown" (empty), §22.5 "Type: number", research/35
 * "unknown" for a mixed `if`. The other names are Blok's: Notion's are unmeasured.
 */
const typeLabel = (type: FormulaType | null): string => {
  if (type === null || type.kind === 'empty' || type.kind === 'any') return 'unknown';

  return type.kind;
};

/** The word the caret sits at the end of. A number is not a word: after `* 2` the whole list stays. */
const wordBefore = (text: string, caret: number): string => /[\p{L}_$][\p{L}\p{N}_$]*$/u.exec(text.slice(0, caret))?.[0] ?? '';

/** notion-spec-2 §25.1: after a number, a closed call or a string the list offers only Built-ins. */
const endsInOperand = (text: string, caret: number): boolean => /[\p{N})"\]]\s*$/u.test(text.slice(0, caret));

/**
 * Notion's formula editor (H-fx): the expression at the top, a live preview,
 * the compile error, and a list of properties and functions. The property
 * stores ids; the editor shows names.
 */
class FormulaEditor implements FormulaEditorHandle {
  private readonly root = document.createElement('div');
  private readonly field: FormulaField;
  private readonly input: HTMLElement;
  private readonly preview = document.createElement('div');
  private readonly error = document.createElement('div');
  private readonly list = document.createElement('div');
  private readonly type = document.createElement('span');
  private readonly help = document.createElement('div');
  private readonly popover: CellPopover;
  /** The row the help pane describes, by `data-name`. */
  private active: string | null = null;
  /** The rows the list shows, in order. */
  private references: Reference[] = [];
  /** Whether the list showed only Built-ins last time: a switch highlights its first row again. */
  private builtInsOnly = false;
  private open = true;
  /** The formula as it opened: Escape on it writes nothing. */
  private readonly initial: string;
  private readonly rowButton = document.createElement('button');
  private rowId: string | undefined;
  private picker: HTMLElement | null = null;
  /** notion-spec-2 §25.1: shown left of the × only while the formula differs from the saved one. */
  private readonly discard = document.createElement('button');
  private readonly result = document.createElement('div');
  private debug = false;

  constructor(anchor: HTMLElement, private readonly options: FormulaEditorOptions) {
    const t = (key: string): string => options.i18n.t(key);

    this.root.setAttribute('data-blok-database-formula-editor', '');
    this.field = new FormulaField(options.schema, () => this.refresh());
    this.input = this.field.element;
    this.input.setAttribute('data-blok-database-formula-input', '');
    this.input.setAttribute('data-blok-field', 'text');
    this.input.setAttribute('aria-label', t('tools.database.formulaLabel'));
    this.input.setAttribute('data-placeholder', t('tools.database.formulaPlaceholder'));
    this.field.reset(formatFormulaForDisplay(options.property.formula?.expression ?? '', options.schema, options.relatedSchema ?? []));
    this.initial = this.field.value;
    this.preview.setAttribute('data-blok-database-formula-preview', '');
    this.preview.setAttribute('aria-live', 'polite');
    this.error.setAttribute('data-blok-database-formula-error', '');
    this.error.setAttribute('role', 'alert');
    this.list.setAttribute('data-blok-database-formula-reference', '');
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', t('tools.database.formulaReference'));
    this.type.setAttribute('data-blok-database-formula-type', '');
    this.help.setAttribute('data-blok-database-formula-help', '');
    // Only this pane reaches a round corner; the popover's thumb follows one scroller.
    this.help.setAttribute('data-blok-popover-scroller', '');

    const head = document.createElement('div');
    const title = document.createElement('span');
    const close = document.createElement('button');

    head.setAttribute('data-blok-database-formula-head', '');
    title.setAttribute('data-blok-database-formula-title', '');
    title.textContent = t('tools.database.editFormula');
    close.type = 'button';
    close.setAttribute('data-blok-database-formula-close', '');
    close.setAttribute('aria-label', t('tools.database.close'));
    close.innerHTML = IconCross16;
    close.addEventListener('click', () => this.leave(true));
    this.discard.type = 'button';
    this.discard.setAttribute('data-blok-database-formula-discard', '');
    this.discard.textContent = t('tools.database.formulaDiscard');
    this.discard.addEventListener('click', () => {
      this.field.reset(this.initial);
      this.input.focus();
      this.field.setCaret(this.initial.length);
      this.refresh();
    });
    head.append(title, close);
    this.root.append(head, this.input, this.renderPreviewArea(), this.error, this.renderPanes());

    this.root.addEventListener('pointerdown', (event) => {
      const target = event.target instanceof Node ? event.target : null;

      if (this.picker !== null && !this.picker.contains(target) && !this.rowButton.contains(target)) this.closePicker();
    });
    // notion-spec-2 §26.3: the arrows walk the list and Enter inserts the highlighted row; the box stays open.
    this.input.addEventListener('keydown', (event) => {
      if (event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        this.moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const ref = this.references.find((candidate) => candidate.name === this.active);

        if (ref !== undefined) this.insert(ref.insert);
      }
    });

    this.popover = new CellPopover({
      anchor,
      content: this.root,
      // notion-spec-2 §18.3: the Edit formula box is 740 wide, and kept inside the window (bottom at window − 12).
      minWidth: '740px',
      cover: true,
      // §25.1: Escape in the row picker closes only the picker.
      onEscape: () => (this.picker === null ? this.leave(true) : this.closePicker()),
      // §25.1 (39-after-outside.png): a click outside keeps the typed formula.
      onDismiss: () => this.leave(false),
    });
    this.refresh();
    this.popover.show();
    this.input.focus();
    this.field.setCaret(this.initial.length);
    // The list depends on the text before the caret, which was unset at the first render.
    this.renderReference();
  }

  close(): void {
    this.finish(true);
  }

  private finish(closePopover: boolean): void {
    if (!this.open) return;
    this.open = false;
    this.field.dispose();
    if (closePopover) this.popover.close();
    this.options.onClose?.();
  }

  /**
   * notion-spec-2 §18.3, §25.1: Escape, × and a click outside all save the typed formula.
   * One that does not compile closes unsaved (unmeasured).
   */
  private leave(closePopover: boolean): void {
    const compiled = this.options.compile(this.field.value);

    if (this.field.value !== this.initial && compiled.ok) {
      this.options.onSave(serializeFormula(compiled.formula));
    }
    this.finish(closePopover);
  }

  /** "Preview with <row>" over the output and its "Type: …" badge. */
  private renderPreviewArea(): HTMLElement {
    const area = document.createElement('div');
    const top = document.createElement('div');
    const result = this.result;

    area.setAttribute('data-blok-database-formula-preview-area', '');
    top.setAttribute('data-blok-database-formula-preview-head', '');
    result.setAttribute('data-blok-database-formula-result', '');
    const rows = this.options.previewRows ?? [];

    this.rowId = rows.find((row) => row.id === this.options.previewRowId)?.id ?? rows.at(0)?.id;
    if (this.rowId !== undefined) {
      const label = document.createElement('span');

      label.setAttribute('data-blok-database-formula-preview-label', '');
      label.textContent = this.options.i18n.t('tools.database.formulaPreviewWith');
      this.rowButton.type = 'button';
      this.rowButton.setAttribute('data-blok-database-formula-preview-row', '');
      this.rowButton.setAttribute('aria-haspopup', 'listbox');
      this.rowButton.setAttribute('aria-expanded', 'false');
      this.rowButton.addEventListener('click', () => (this.picker === null ? this.openPicker() : this.closePicker()));
      this.renderRowButton();
      top.append(label, this.rowButton);
    }
    top.append(this.renderDebugSwitch());
    result.append(this.preview, this.type);
    area.append(top, result);

    return area;
  }

  /** notion-spec-2 §25.1 (debug-on.txt): a 30x18 switch at the end of the preview line, "Debug mode" after it. */
  private renderDebugSwitch(): HTMLElement {
    const button = document.createElement('button');
    const track = document.createElement('span');
    const label = document.createElement('span');

    button.type = 'button';
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-checked', 'false');
    button.setAttribute('data-blok-database-formula-debug', '');
    track.setAttribute('data-blok-database-switch-track', '');
    track.append(document.createElement('span'));
    label.textContent = this.options.i18n.t('tools.database.formulaDebugMode');
    button.append(track, label);
    button.addEventListener('click', () => {
      this.debug = !this.debug;
      button.setAttribute('aria-checked', String(this.debug));
      this.result.toggleAttribute('data-debug', this.debug);
      this.refresh();
    });

    return button;
  }

  private renderRowButton(): void {
    const title = document.createElement('span');

    title.textContent = this.options.previewRows?.find((row) => row.id === this.rowId)?.title ?? '';
    this.rowButton.replaceChildren(glyph('data-blok-database-formula-preview-icon', IconPageEmpty16), title, glyph('data-blok-database-formula-preview-chevron', IconChevronDown16));
  }

  /** notion-spec-2 §25.1 (31-preview-picker.png): a Search field, then one row per database row, ✓ on the current one. */
  private openPicker(): void {
    const picker = document.createElement('div');
    const search = document.createElement('input');
    const list = document.createElement('div');
    const label = this.options.i18n.t('tools.database.searchLabel');
    const fill = (): void => {
      const query = search.value.trim().toLowerCase();

      list.replaceChildren(...(this.options.previewRows ?? [])
        .filter((row) => row.title.toLowerCase().includes(query))
        .map((row) => this.renderPickerOption(row)));
    };

    picker.setAttribute('data-blok-database-formula-preview-picker', '');
    picker.style.width = menuWidthPx('db-formula-preview-picker', this.options.i18n.getLocale?.());
    search.type = 'text';
    search.placeholder = label;
    search.setAttribute('aria-label', label);
    search.setAttribute('data-blok-field', 'text');
    search.addEventListener('input', fill);
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      list.querySelector<HTMLElement>('[data-blok-database-formula-preview-option]')?.click();
    });
    list.setAttribute('role', 'listbox');
    picker.append(search, list);
    fill();
    this.picker = picker;
    this.rowButton.setAttribute('aria-expanded', 'true');
    this.rowButton.after(picker);
    picker.style.left = `${this.rowButton.offsetLeft}px`;
    search.focus();
  }

  private renderPickerOption(row: { id: string; title: string }): HTMLElement {
    const option = document.createElement('div');
    const title = document.createElement('span');
    const selected = row.id === this.rowId;

    option.setAttribute('data-blok-database-formula-preview-option', '');
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(selected));
    title.setAttribute('data-blok-database-formula-preview-title', '');
    title.textContent = row.title;
    option.append(glyph('data-blok-database-formula-preview-icon', IconPageEmpty16), title);
    if (selected) option.append(glyph('data-blok-database-formula-preview-check', IconCheck16));
    option.addEventListener('click', () => {
      this.rowId = row.id;
      this.renderRowButton();
      this.closePicker();
      this.refresh();
    });

    return option;
  }

  private closePicker(): void {
    this.picker?.remove();
    this.picker = null;
    this.rowButton.setAttribute('aria-expanded', 'false');
    this.input.focus();
  }

  /** The list on the left, its help on the right. */
  private renderPanes(): HTMLElement {
    const panes = document.createElement('div');

    panes.setAttribute('data-blok-database-formula-panes', '');
    this.list.addEventListener('mousemove', (event) => {
      const item = event.target instanceof Element ? event.target.closest('[data-blok-database-formula-reference-item]') : null;
      const name = item?.getAttribute('data-name') ?? null;

      if (name !== null) this.highlight(name);
    });
    panes.append(this.list, this.help);

    return panes;
  }

  /** Moves the highlight in place: a rebuilt list would lose its scroll. */
  private highlight(name: string): HTMLElement | null {
    if (name === this.active) return null;
    this.active = name;
    const rows = [...this.list.querySelectorAll<HTMLElement>('[data-blok-database-formula-reference-item]')];

    rows.forEach((el) => el.setAttribute('aria-selected', String(el.getAttribute('data-name') === name)));
    this.renderHelp(this.references.find((ref) => ref.name === name));

    return rows.find((el) => el.getAttribute('data-name') === name) ?? null;
  }

  private moveHighlight(step: 1 | -1): void {
    const index = this.references.findIndex((ref) => ref.name === this.active);
    const next = this.references.at(Math.min(Math.max(index + step, 0), this.references.length - 1));

    if (next !== undefined) this.highlight(next.name)?.scrollIntoView?.({ block: 'nearest' });
  }

  private refresh(): void {
    const source = this.field.value;
    const compiled = this.options.compile(source);

    this.error.replaceChildren();
    const output = compiled.ok && source.trim() !== '' ? this.options.preview?.(source, this.rowId) ?? '' : '';

    this.preview.toggleAttribute('data-empty', output === '');
    this.preview.textContent = output === '' ? this.options.i18n.t('tools.database.formulaNoOutput') : output;
    // Only Notion's number tag is measured ("10 num").
    if (this.debug && output !== '' && compiled.ok && compiled.resultType.kind === 'number') {
      const tag = document.createElement('span');

      tag.setAttribute('data-blok-database-formula-debug-type', '');
      tag.textContent = 'num';
      this.preview.append(tag);
    }
    if (source === this.initial) {
      this.discard.remove();
    } else if (!this.discard.isConnected) {
      this.root.querySelector('[data-blok-database-formula-close]')?.before(this.discard);
    }
    this.type.textContent = this.options.i18n.t('tools.database.formulaType', {
      type: typeLabel(compiled.ok && source.trim() !== '' ? compiled.resultType : null),
    });
    if (compiled.ok) {
      this.input.removeAttribute('aria-invalid');
    } else {
      const { code, params, start, end } = compiled.error;
      const message = document.createElement('span');
      const range = document.createElement('code');

      this.input.setAttribute('aria-invalid', 'true');
      message.setAttribute('data-blok-database-formula-error-message', '');
      message.textContent = this.options.i18n.t(formulaErrorKey(code), params);
      range.setAttribute('data-blok-database-formula-error-range', '');
      range.setAttribute('data-start', String(start));
      range.setAttribute('data-end', String(end));
      range.textContent = source.slice(start, end);
      this.error.append(message, ...(end > start ? [range] : []));
    }
    this.renderReference();
  }

  private properties(): Reference[] {
    return this.options.schema
      .filter((p) => p.id !== this.options.property.id)
      .map((p): Reference => ({
        name: `prop:${p.name}`,
        label: p.name,
        insert: `prop(${quote(p.name)})`,
        kind: 'property',
        icon: { kind: p.type, svg: propertyTypeMeta(p.type).icon16 },
        // `C8-formula-open.png`: "URL property."
        description: this.options.i18n.t('tools.database.formulaPropertyHelp', { type: this.options.i18n.t(propertyTypeMeta(p.type).labelKey) }),
        examples: propertyExamples(p),
      }));
  }

  /** notion-spec-2 §25.1: the operators after an operand, else not, true and false. */
  private builtIns(afterOperand: boolean): Reference[] {
    if (afterOperand) {
      return FORMULA_OPERATORS.map(([op, result]): Reference => ({
        name: op,
        label: op,
        insert: ` ${op} `,
        kind: 'function',
        icon: { kind: result, svg: result === 'number' ? IconHash16 : IconCheckbox16 },
        ...this.helpOf(op),
      }));
    }

    return FORMULA_VALUES.map(([word, insert]): Reference => ({
      name: word,
      label: word,
      insert,
      kind: 'function',
      icon: { kind: 'boolean', svg: IconCheckbox16 },
      ...this.helpOf(word),
    }));
  }

  private functions(names: readonly string[]): Reference[] {
    return names.map((name): Reference => ({
      name: `${name}()`,
      label: `${name}()`,
      insert: `${name}(`,
      kind: 'function',
      ...this.helpOf(`${name}()`),
    }));
  }

  private helpOf(name: string): Pick<Reference, 'description' | 'examples'> {
    const entry = FORMULA_HELP[name] as typeof FORMULA_HELP[string] | undefined;

    return entry === undefined ? {} : { description: this.options.i18n.t(entry.key), examples: entry.examples };
  }

  /** The type of the text before the caret, when it compiles: only functions it fits follow it. */
  private operandType(caret: number): FormulaType | null {
    const compiled = this.options.compile(this.field.value.slice(0, caret));

    return compiled.ok ? compiled.resultType : null;
  }

  private renderReference(): void {
    const caret = this.field.caret();
    const word = wordBefore(this.field.value, caret).toLowerCase();
    const afterOperand = word === '' && endsInOperand(this.field.value, caret);
    const operand = afterOperand ? this.operandType(caret) : null;
    const matches = (ref: Reference): boolean => word === '' || ref.label.toLowerCase().startsWith(word);
    const groups: Array<[string, Reference[]]> = [
      ['tools.database.propertiesSection', afterOperand ? [] : this.properties()],
      ['tools.database.formulaBuiltIns', this.builtIns(afterOperand)],
      ...FORMULA_FUNCTION_GROUPS.map((group): [string, Reference[]] => [
        group.labelKey,
        this.functions(operand === null ? group.names : group.names.filter((name) => fitsAfter(name, operand))),
      ]),
    ];
    const sections = groups.map(([key, refs]): [string, Reference[]] => [key, refs.filter(matches)]);
    const section = ([labelKey, shown]: [string, Reference[]]): HTMLElement[] => {
      if (shown.length === 0) return [];
      const label = document.createElement('div');

      label.setAttribute('data-blok-database-formula-reference-label', '');
      label.setAttribute('role', 'presentation');
      label.textContent = this.options.i18n.t(labelKey);

      return [label, ...shown.map((ref) => this.renderItem(ref))];
    };

    if (afterOperand !== this.builtInsOnly) this.active = null;
    this.builtInsOnly = afterOperand;
    this.references = sections.flatMap(([, refs]) => refs);
    const active = this.references.find((ref) => ref.name === this.active) ?? this.references.at(0);

    this.active = active?.name ?? null;
    this.list.replaceChildren(...sections.flatMap(section));
    this.renderHelp(active);
  }

  /** `C8-formula-open.png`: the name with its glyph, the description, then a bare example. */
  private renderHelp(ref: Reference | undefined): void {
    this.help.replaceChildren();
    if (ref === undefined) return;
    const name = document.createElement('div');
    const icon = document.createElement('span');
    const label = document.createElement('span');

    name.setAttribute('data-blok-database-formula-help-name', '');
    icon.setAttribute('data-blok-database-formula-reference-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = ref.icon?.svg ?? '';
    label.textContent = ref.label;
    name.append(...(ref.icon === undefined ? [] : [icon]), label);
    this.help.append(name);
    if (ref.description === undefined) return;
    const description = document.createElement('div');

    description.setAttribute('data-blok-database-formula-help-description', '');
    description.textContent = ref.description;
    const examples = document.createElement('div');

    examples.setAttribute('data-blok-database-formula-help-examples', '');
    examples.append(...(ref.examples ?? []).map((example) => this.renderExample(example)));
    this.help.append(description, examples);
  }

  /** notion-spec-2 §25.1 (`32-formula-typed.png`): the code, "= result" under it, a copy button at the right. */
  private renderExample({ code, result }: FormulaExample): HTMLElement {
    const box = document.createElement('div');
    const source = document.createElement('div');
    const copy = document.createElement('button');

    box.setAttribute('data-blok-database-formula-help-example', '');
    source.setAttribute('data-blok-database-formula-help-code', '');
    renderFormulaInto(source, code, this.options.schema);
    paintFormulaInto(source);
    box.append(source);
    if (result !== undefined) {
      const line = document.createElement('div');

      line.setAttribute('data-blok-database-formula-help-result', '');
      line.textContent = `= ${result}`;
      box.append(line);
    }
    copy.type = 'button';
    copy.setAttribute('data-blok-database-formula-help-copy', '');
    copy.setAttribute('aria-label', this.options.i18n.t('tools.database.cellCopy'));
    copy.innerHTML = IconCopy16;
    // The formula field keeps the caret.
    copy.addEventListener('mousedown', (event) => event.preventDefault());
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(code).catch(() => undefined);
    });
    box.append(copy);

    return box;
  }

  private renderItem(ref: Reference): HTMLElement {
    const item = document.createElement('div');
    const icon = document.createElement('span');
    const label = document.createElement('span');

    item.setAttribute('data-blok-database-formula-reference-item', ref.kind);
    item.setAttribute('data-name', ref.name);
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(ref.name === this.active));
    icon.setAttribute('data-blok-database-formula-reference-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    if (ref.icon !== undefined) {
      icon.setAttribute('data-kind', ref.icon.kind);
      icon.innerHTML = ref.icon.svg;
    }
    label.textContent = ref.label;
    // `32-formula-typed.png`: a ↩ at the row's end; CSS shows it on the highlighted row only.
    item.append(icon, label, glyph('data-blok-database-formula-reference-return', IconUTurnLeft20));
    item.addEventListener('mousedown', (event) => event.preventDefault());
    item.addEventListener('click', () => this.insert(ref.insert));

    return item;
  }

  /** Replaces the word at the caret with `text`. */
  private insert(text: string): void {
    const caret = this.field.caret();

    this.input.focus();
    this.field.replace(caret - wordBefore(this.field.value, caret).length, caret, text);
  }
}

const glyph = (attribute: string, svg: string): HTMLElement => {
  const holder = document.createElement('span');

  holder.setAttribute(attribute, '');
  holder.setAttribute('aria-hidden', 'true');
  holder.innerHTML = svg;

  return holder;
};

export const openFormulaEditor = (anchor: HTMLElement, options: FormulaEditorOptions): FormulaEditorHandle =>
  new FormulaEditor(anchor, options);
