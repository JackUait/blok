import { getElementDirection } from '../../components/utils/direction';
import { DatabaseDropLine } from './database-drop-line';

/** Where a dropped file's new row goes: next to `anchorRowId`, or first when there is none. */
export interface FileDropPlace {
  groupKey: string | null;
  anchorRowId: string | null;
  side: 'before' | 'after';
}

export interface FileDropOptions {
  /** The database's view area. A drag outside its rows and columns is left to the page. */
  container: HTMLElement;
  /** Whether a cell of this property takes a dropped file (a Files property with an uploader). */
  filesCell: (propertyId: string) => boolean;
  onRow: (files: File[], place: FileDropPlace) => void;
  onCell: (rowId: string, propertyId: string, files: File[]) => void;
}

type Target =
  | { kind: 'cell'; cell: HTMLElement; rowId: string; propertyId: string }
  | { kind: 'row'; place: FileDropPlace; line: { left: number; centerY: number; width: number } };

const ROW = '[data-blok-database-table-row]';
const CARD = '[data-blok-database-card]';
const PLATE = 'data-blok-database-file-drop-plate';
/** Core's file-drop line stands down inside an element with this cue (paste/index.ts). */
const CUE = 'data-blok-drop-cue';
/** r11-audit-blocks file-drop-on-database: Notion's row line, and the empty view's, start this far left of the grid. */
const ROW_LINE_LEAD = 8;

/** The lead goes on the inline-start side, where the row gutter is: the right in RTL. */
const leadOf = (el: Element): { left: number; right: number } =>
  getElementDirection(el) === 'rtl' ? { left: 0, right: ROW_LINE_LEAD } : { left: ROW_LINE_LEAD, right: 0 };
/** r6-notion-b item 20: a board card line sits 3px above the card, or 2px under it. */
const CARD_LINE_ABOVE = 3;
const CARD_LINE_BELOW = 2;

const hasFiles = (event: DragEvent): boolean => {
  const transfer = event.dataTransfer;

  return transfer !== null && transfer !== undefined && (Array.from(transfer.types ?? []).includes('Files') || (transfer.files?.length ?? 0) > 0);
};

const rowIdOf = (el: Element | null | undefined): string | null => el?.getAttribute('data-row-id') ?? null;

/**
 * r6-notion-b items 20 and 21: a file dragged over a database view. Between rows
 * (or cards) it shows the row line and makes a new row there; over a Files cell
 * it plates the cell and adds the file to it.
 */
export class DatabaseFileDrop {
  private readonly line: DatabaseDropLine;
  private plated: HTMLElement | null = null;

  constructor(private readonly options: FileDropOptions) {
    this.line = new DatabaseDropLine(options.container);
    options.container.addEventListener('dragover', this.handleOver);
    options.container.addEventListener('dragleave', this.handleLeave);
    options.container.addEventListener('drop', this.handleDrop);
  }

  destroy(): void {
    this.options.container.removeEventListener('dragover', this.handleOver);
    this.options.container.removeEventListener('dragleave', this.handleLeave);
    this.options.container.removeEventListener('drop', this.handleDrop);
    this.clear();
    this.line.destroy();
  }

  private readonly handleOver = (event: DragEvent): void => {
    const target = hasFiles(event) ? this.targetOf(event) : null;

    if (target === null) {
      this.clear();

      return;
    }
    event.preventDefault();
    const transfer = event.dataTransfer;

    if (transfer !== null) transfer.dropEffect = 'copy';
    // Set before core's holder listener reads it: this event bubbles there next.
    if (!this.options.container.hasAttribute(CUE)) this.options.container.setAttribute(CUE, 'plate');
    if (target.kind === 'cell') {
      this.line.hide();
      this.plate(target.cell);

      return;
    }
    this.plate(null);
    this.line.showHorizontal(target.line);
  };

  private readonly handleLeave = (event: DragEvent): void => {
    const to = event.relatedTarget;

    if (!(to instanceof Node) || !this.options.container.contains(to)) this.clear();
  };

  private readonly handleDrop = (event: DragEvent): void => {
    const target = hasFiles(event) ? this.targetOf(event) : null;

    this.clear();
    if (target === null) return;
    // Core would insert the file as an image block after the database.
    event.preventDefault();
    event.stopPropagation();
    const files = [...(event.dataTransfer?.files ?? [])];

    if (files.length === 0) return;
    if (target.kind === 'cell') {
      this.options.onCell(target.rowId, target.propertyId, files);
    } else {
      this.options.onRow(files, target.place);
    }
  };

  private clear(): void {
    this.plate(null);
    this.line.hide();
    if (this.options.container.hasAttribute(CUE)) this.options.container.removeAttribute(CUE);
  }

  private plate(cell: HTMLElement | null): void {
    if (this.plated === cell) return;
    this.plated?.removeAttribute(PLATE);
    cell?.setAttribute(PLATE, '');
    this.plated = cell;
  }

  private targetOf(event: DragEvent): Target | null {
    const el = event.target instanceof Element ? event.target : null;

    if (el === null || !this.options.container.contains(el)) return null;
    const y = event.clientY;
    const cell = el.closest<HTMLElement>('[role="gridcell"][data-property-id]');
    const propertyId = cell?.getAttribute('data-property-id');
    const cellRow = rowIdOf(cell?.closest(ROW));

    if (cell !== null && cell !== undefined && typeof propertyId === 'string' && cellRow !== null && this.options.filesCell(propertyId)) {
      return { kind: 'cell', cell, rowId: cellRow, propertyId };
    }

    const card = el.closest(CARD);
    const column = el.closest('[data-blok-database-column]');

    if (column !== null) {
      return this.besideItem(card ?? [...column.querySelectorAll(CARD)].at(-1) ?? null, card !== null ? y : Infinity, column.getAttribute('data-option-id'), true);
    }

    const row = el.closest(ROW);
    const section = el.closest('[data-blok-database-table-group], [data-blok-database-table-grid]');

    if (row !== null) {
      return this.besideItem(row, y, this.groupKeyOf(row), false);
    }
    if (section === null) return null;
    const last = [...section.querySelectorAll(ROW)].at(-1);

    if (last !== undefined) {
      return this.besideItem(last, Infinity, this.groupKeyOf(last), false);
    }
    // r6-notion-b item 20, empty view: the line under the header, where the first row would go.
    const header = section.querySelector('[data-blok-database-table-header]')?.getBoundingClientRect();

    if (header === undefined) return null;
    // The empty grid runs past the scroller; the line stops where the scroller cuts it (r9-audit-media).
    const view = section.closest('[data-blok-database-table-scroller]')?.getBoundingClientRect();
    const lead = leadOf(section);
    const left = view === undefined ? header.left - lead.left : Math.max(header.left - lead.left, view.left);
    const right = view === undefined ? header.right + lead.right : Math.min(header.right + lead.right, view.right);

    return {
      kind: 'row',
      place: { groupKey: this.groupKeyOf(section), anchorRowId: null, side: 'after' },
      line: { left, centerY: header.bottom, width: right - left },
    };
  }

  private groupKeyOf(el: Element): string | null {
    return el.closest('[data-blok-database-table-group]')?.getAttribute('data-group-key') ?? null;
  }

  /** The line on the item's top edge over its upper half, else on its bottom edge. Notion counts the exact middle as above. */
  private besideItem(item: Element | null, y: number, groupKey: string | null, card: boolean): Target | null {
    if (item === null) {
      return null;
    }
    const box = item.getBoundingClientRect();
    const side = y <= box.top + box.height / 2 ? 'before' : 'after';
    const edge = side === 'before' ? box.top - (card ? CARD_LINE_ABOVE : 0) : box.bottom + (card ? CARD_LINE_BELOW : 0);
    const lead = card ? { left: 0, right: 0 } : leadOf(item);

    return {
      kind: 'row',
      place: { groupKey, anchorRowId: rowIdOf(item), side },
      line: { left: box.left - lead.left, centerY: edge, width: box.width + lead.left + lead.right },
    };
  }
}
