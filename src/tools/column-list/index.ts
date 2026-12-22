import { COLUMN_LIST_ACTION_HANDLERS } from '../../shared/tool-actions/columns';
import { describeColumnList } from '../../shared/tool-descriptions/column-list';
import type {
  API,
  BlockOrigin,
  BlockTool,
  BlockToolConstructorOptions,
  ToolboxConfig,
} from '../../../types';
import {
  COLUMNS_ATTR,
  COLUMNS_STATIC_GUTTER_ATTR,
  COLUMN_RESIZER_ATTR,
  COLUMN_TOOL,
  buildColumnResizers,
} from '../columns-shared';
import { mountChildBlocks } from '../nested-blocks';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { twMerge } from '../../components/utils/tw';
import { buildIconColumnsCount } from '../../components/icons';
import type { ColumnListData } from './types';
import { renderColumnsPreview } from './preview';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Origins that mean "the author just made this block" — the only ones allowed to
 * seed default children. Written as an allow-list so a future origin fails
 * CLOSED (never seeds) instead of silently opting in. `undefined` is included
 * because core always supplies an origin: an absent one means a host hand-built
 * the constructor options, which is an explicit creation.
 */
const CREATION_ORIGINS: ReadonlySet<BlockOrigin | undefined> = new Set<BlockOrigin | undefined>([
  undefined,
  'user',
  'api',
  'convert',
]);

/**
 * ColumnList block — horizontal container that hosts column children.
 * Created via slash-menu presets carrying a transient `columnCount` seed.
 */
export class ColumnList implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'column_list';
  }

  public static get describe(): typeof describeColumnList {
    return describeColumnList;
  }

  public static set describe(value: typeof describeColumnList) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): typeof COLUMN_LIST_ACTION_HANDLERS {
    return COLUMN_LIST_ACTION_HANDLERS;
  }

  public static set actionHandlers(value: typeof COLUMN_LIST_ACTION_HANDLERS) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private readonly api: API;
  private _data: ColumnListData;
  private readonly blockId: string;
  private readOnly: boolean;
  private container: HTMLElement | null = null;
  private evictionScheduled = false;
  /**
   * True when this instance is a genuine CREATION (a slash-menu preset, a
   * programmatic insert, a turn-into) rather than a re-materialisation of a list
   * the document already describes. Only a creation may seed columns.
   *
   * An absent origin means a host hand-built the constructor options, which is
   * an explicit creation — same default core applies.
   */
  private readonly isCreation: boolean;

  constructor({ data, api, block, readOnly, origin }: BlockToolConstructorOptions<ColumnListData>) {
    this.api = api;
    this._data = { ...data };
    this.blockId = block.id;
    this.readOnly = readOnly;
    this.isCreation = CREATION_ORIGINS.has(origin);
  }

  public render(): HTMLElement {
    const container = document.createElement('div');

    // Horizontal gutter comes from the resizer elements, not flex gap, so a
    // separator can live in the space between columns. Keep a vertical gap for
    // the responsive stacked layout.
    container.className = twMerge('flex', 'flex-row', 'flex-wrap', 'gap-y-4', 'w-full');
    container.setAttribute(COLUMNS_ATTR, '');
    container.setAttribute('data-blok-testid', 'column-list');
    container.setAttribute(DATA_ATTR.nestedBlocks, '');
    // The row holds nothing but its column children and saves no data at all,
    // so a write on a child holder is never a row edit. Same declaration as
    // callout/toggle/toggle-heading make on their child containers.
    container.setAttribute(DATA_ATTR.mutationFree, 'true');

    // In read-only mode no resizers are built, so the container must supply the
    // horizontal gutter itself — otherwise columns render flush with no gap.
    if (this.readOnly) {
      container.setAttribute(COLUMNS_STATIC_GUTTER_ATTR, '');
    }

    this.container = container;

    return container;
  }

  public rendered(): void {
    if (this.container === null) {
      return;
    }

    const children = this.api.blocks.getChildren(this.blockId);

    if (children.length === 0) {
      // Seeding is a one-shot CREATION action, so it keys off WHY this instance
      // exists — not off editor state at render time. Every re-materialisation
      // (a document load, an undo/redo or remote replay, a paste that brings its
      // own columns, the off-tree probe `composeBlockData` builds) fires
      // rendered() BEFORE the restored columns' own add events land, so
      // getChildren() is only TRANSIENTLY empty here; seeding then fabricates
      // phantom columns AND displaces the real ones, which arrive orphaned at
      // root — the "2 columns silently became 4" corruption. The restored
      // columns re-mount via their own setBlockParent. (Column solves the
      // analogous re-seed hazard with its `populated` latch; a re-added list
      // gets a fresh instance, so it needs this check.)
      if (!this.isCreation) {
        return;
      }

      // Drag-beside inserts the list and then fills it with explicit columns,
      // so it opts out of the default auto-seed via the transient noSeed flag.
      if (this._data.noSeed !== true) {
        this.seedColumns();
      }

      return;
    }

    // STRUCTURAL INVARIANT (path-independent): a column_list renders EACH of its
    // children as a column, so a NON-`column` child would materialise as a
    // phantom extra column and shove the real columns sideways — the "2 columns
    // silently became 4 / content scrambled" corruption. `setBlockParent` is
    // called raw by ~30 sites (paste, drag, table, database, keyboard) and none
    // validate the child type, and a document may ALREADY be corrupted on disk by
    // the bug BEFORE this defense shipped. So render ONLY the genuine columns —
    // the phantom is unreachable no matter HOW a rogue child entered the model.
    const columnChildren = children.filter(child => child.name === COLUMN_TOOL);

    mountChildBlocks(this.container, columnChildren);
    buildColumnResizers(this.container, columnChildren.map(child => child.holder), this.readOnly, this.api, this.blockId);

    // A rogue child is never a legitimate transient (a column_list's only valid
    // children are columns; leaves parent to a `column`, never to the list), so
    // evict it from the MODEL too — otherwise it lingers invisibly in saved data
    // and the corruption survives every reload. Defer the eviction until the
    // current operation settles (`isSyncingFromYjs` back to 0): mutating mid
    // undo/redo replay is the RC2 hazard (it would write a stray parentId into
    // Yjs). The render filter above already blocks the phantom synchronously, so
    // deferring the model heal costs nothing visible.
    if (columnChildren.length !== children.length) {
      this.scheduleRogueEviction();
    }
  }

  /**
   * Evict every non-`column` direct child of this list once the editor is no
   * longer replaying Yjs history, re-validating at eviction time (the block may
   * have moved or been removed while we waited). Idempotent and self-terminating.
   */
  private scheduleRogueEviction(): void {
    if (this.evictionScheduled) {
      return;
    }

    this.evictionScheduled = true;

    const run = (): void => {
      // Still settling (load atomic wrapper or an in-flight undo/redo batch) —
      // try again next frame rather than write into Yjs mid-replay.
      if (this.api.blocks.isSyncingFromYjs) {
        requestAnimationFrame(run);

        return;
      }

      this.evictionScheduled = false;

      // Re-read: the tree has settled, so anything that is STILL a non-column
      // child of this list is genuine corruption, not a transient.
      // Last rogue first: each one leaving goes to the end of the list's run.
      const evict = (): void => this.api.blocks.getChildren(this.blockId)
        .filter(child => child.name !== COLUMN_TOOL)
        .reverse()
        .forEach(child => this.api.blocks.setBlockParent(child.id, null));

      // A repair of the stored tree, not the user's edit: it is no undo step.
      if (this.api.blocks.transactWithoutCapture !== undefined) {
        this.api.blocks.transactWithoutCapture(evict);
      } else {
        evict();
      }
    };

    requestAnimationFrame(run);
  }

  private seedColumns(): void {
    const container = this.container;

    if (container === null) {
      return;
    }

    const count = this._data.columnCount ?? 2;

    if (this.api.blocks.getBlockIndex(this.blockId) === undefined) {
      return;
    }

    // Clear the transient seed so a later re-render never re-seeds.
    this._data = { ...this._data, columnCount: undefined };

    const columns = Array.from({ length: count }).map((_, i) => {
      // Each column seeds and focuses its paragraph inside this insert, so the
      // LAST one would win the caret: tag every column but the first noFocus.
      const column = this.api.blocks.insertAt(COLUMN_TOOL, { noFocus: i !== 0 }, { parentId: this.blockId, position: 'end' });

      container.appendChild(column.holder);

      return column;
    });

    buildColumnResizers(container, columns.map(column => column.holder), this.readOnly, this.api, this.blockId);
  }

  /**
   * Toggle read-only mode in place: the columns themselves are pure layout,
   * only the resize separators are interactive — drop them when entering
   * read-only, rebuild them when leaving.
   */
  public setReadOnly(state: boolean): void {
    this.readOnly = state;

    if (this.container === null) {
      return;
    }

    if (state) {
      this.container
        .querySelectorAll(`[${COLUMN_RESIZER_ATTR}]`)
        .forEach(resizer => resizer.remove());

      // Resizers gone — the container now owns the gutter.
      this.container.setAttribute(COLUMNS_STATIC_GUTTER_ATTR, '');

      return;
    }

    // Resizers reinstate the gutter, so drop the container's static one to
    // avoid doubling the gap.
    this.container.removeAttribute(COLUMNS_STATIC_GUTTER_ATTR);

    const children = this.api.blocks.getChildren(this.blockId);

    buildColumnResizers(this.container, children.map(child => child.holder), false, this.api, this.blockId);
  }

  public save(): ColumnListData {
    return {};
  }

  public validate(_data: ColumnListData): boolean {
    return true;
  }

  public static get toolbox(): ToolboxConfig {
    const base = {
      searchTerms: ['columns', 'cols', 'layout', 'grid'],
      searchTermKeys: ['columns', 'layout'],
    };

    return [2, 3, 4, 5].map(count => ({
      ...base,
      icon: buildIconColumnsCount(count),
      titleKey: `tools.columns.col${count}`,
      name: `column_list-${count}`,
      data: { columnCount: count },
      searchTerms: [...base.searchTerms, `${count}c`, `c${count}`],
      section: 'advanced' as const,
      preview: {
        render: () => renderColumnsPreview(count),
        descriptionKey: 'toolbox.preview.columns',
        descriptionParams: { count },
      },
    }));
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * A column_list's child blocks ARE its columns — it renders each one as a
   * column of the row. An outside block nested into it would become a column
   * that is not a `column`, so core must never let a user gesture adopt one.
   */
  public static get ownsChildren(): boolean {
    return true;
  }

  /**
   * The row is layout, not a text container: Enter inside it must never unwrap
   * the row and strand the line beside the columns.
   */
  public static get keepsChildrenOnEnter(): boolean {
    return true;
  }

  /**
   * Deleting it deletes everything inside it
   */
  public static get deletesChildren(): boolean {
    return true;
  }

  /**
   * Layout: no indent for what is inside. The list itself is still a block
   * you select (RULES C5); its columns are not.
   */
  public static get isLayout(): boolean {
    return true;
  }

  /**
   * One menu title for every column count, as Notion's "Columns". The
   * toolbox entries name a count ("2 columns").
   */
  public static get blockMenu(): { titleKey: string } {
    return { titleKey: 'toolNames.columns' };
  }
}

export type { ColumnListData };
