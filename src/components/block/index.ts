import type {
  BlockAPI as BlockAPIInterface,
  BlockOrigin,
  BlockTool as IBlockTool,
  BlockToolData,
  SanitizerConfig,
  ToolConfig,
  ToolboxConfigEntry,
  PopoverItemParams,
  PageHeaderAction,
} from '../../../types';
import type { BlockTuneData } from '../../../types/block-tunes/block-tune-data';
import type { BlockTuneRenderContext } from '../../../types/block-tunes/block-tune';
import type { SavedData } from '../../../types/data-formats';
import type { NavigationStep } from '../../../types/tools/block-tool';
import { DATA_ATTR } from '../constants/data-attributes';
import { isAnnotationType } from '../../shared/annotation-blocks';
import { toggleEmptyMark } from '../dom';
import type { BlokEventMap } from '../events';
import type { API as ApiModules } from '../modules/api';
import type { DragController } from '../modules/drag/DragController';
import type { BlockToolAdapter } from '../tools/block';
import type { ToolsCollection } from '../tools/collection';
import type { BlockTuneAdapter } from '../tools/tune';
import { generateBlockId, isFunction, log } from '../utils';
import { syncAnnotationFocus } from '../utils/annotation-focus';
import { noteParentChange, registerBlockHolder } from '../utils/block-structure';
import { isSameBlockData } from '../utils/blocks';
import { joinTouchingMarks } from '../utils/mark-joins';
import { setupSlicesOf, WAIT_MS, whenIdle, type SliceTask } from '../utils/slices';
import { EventsDispatcher } from '../utils/events';
import { findAllOwn, hasContentMatching, isContentEmpty } from '../utils/own-element';

import { BlockAPI } from './api';
import { DataPersistenceManager, NOT_SYNC } from './data-persistence-manager';
import { InputManager } from './input-manager';
import { syncContentDirection } from './content-direction';
import { MutationHandler } from './mutation-handler';
import { SelectionManager } from './selection-manager';
import { StyleManager } from './style-manager';
import { ToolRenderer } from './tool-renderer';
import { TunesManager } from './tunes-manager';

const isPageHeaderAction = (value: unknown): value is PageHeaderAction => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const action = value as Record<string, unknown>;

  return typeof action.name === 'string' && typeof action.label === 'string' && typeof action.onActivate === 'function'
    && (action.icon === undefined || typeof action.icon === 'string');
};

/** On an adapter's isReadOnly that always says no. A symbol, because an adapter may run with another version of core. */
const NEVER_READ_ONLY = Symbol.for('blok.never-read-only');

/** Tags that hold media content. */
const MEDIA_SELECTOR = ['img', 'iframe', 'video', 'audio', 'source', 'input', 'textarea', 'twitterwidget'].join(',');

/**
 * Interface describes Block class constructor argument
 */
type BlockSaveResult = SavedData & { tunes: { [name: string]: BlockTuneData } };

interface BlockConstructorOptions {
  /**
   * Block's id. Should be passed for existed block, and omitted for a new one.
   */
  id?: string;

  /**
   * Initial Block data
   */
  data: BlockToolData;

  /**
   * Tool object
   */
  tool: BlockToolAdapter;

  /**
   * Blok's API methods
   */
  api: ApiModules;

  /**
   * This flag indicates that the Block should be constructed in the read-only mode.
   */
  readOnly: boolean;

  /**
   * Tunes data for current Block
   */
  tunesData: { [name: string]: BlockTuneData };

  /**
   * Parent block id for hierarchical structure (Notion-like flat-with-references model).
   * When present, this block is a child of the block with the specified id.
   */
  parentId?: string;

  /**
   * Array of child block ids (Notion-like flat-with-references model).
   * References blocks that are children of this block.
   */
  contentIds?: string[];

  /**
   * When true, bind internal mutation watchers immediately instead of when the page is idle.
   * Use for user-created blocks where mutations need to be tracked right away.
   * Note: This controls Block-internal events (MutationObserver, input focus).
   * Module-level events (keyboard handlers) are controlled separately by BlockManager.
   */
  bindMutationWatchersImmediately?: boolean;

  /** Timestamp of the last edit to this block (milliseconds since epoch) */
  lastEditedAt?: number;

  /** ID of the user who last edited this block */
  lastEditedBy?: string | null;

  /** The agent that made the last edit with `lastEditedBy` */
  lastEditedWith?: string | null;

  /** When the block was created, as the stored data says (ms since epoch) */
  createdAt?: number;

  /** Who created the block, as the stored data says */
  createdBy?: string;

  /** The agent that created the block with `createdBy`, as the stored data says */
  createdWith?: string;

  /**
   * Why this Block is being constructed — a creation the author just made, or a
   * re-materialisation of a block the document already describes. Handed
   * straight to the Tool constructor so container Tools can tell a genuine
   * creation (seed default children) from a load / undo-redo replay / paste /
   * off-tree probe (never seed). Defaults to `'api'`, never `'user'`.
   */
  origin?: BlockOrigin;

  /** With a replay origin: this client's undo/redo or a peer's change. */
  replaySource?: 'history' | 'remote';
}

/**
 * @class Block
 * @classdesc This class describes blok`s block, including block`s HTMLElement, data and tool
 * @property {BlockToolAdapter} tool — current block tool (Paragraph, for example)
 * @property {object} CSS — block`s css classes
 */

/**
 * Available Block Tool API methods
 */
export enum BlockToolAPI {
  RENDERED = 'rendered',
  MOVED = 'moved',
  UPDATED = 'updated',
  REMOVED = 'removed',

  ON_PASTE = 'onPaste',
}

/**
 * Names of events used in Block
 */
interface BlockEvents {
  'didMutated': Block,
}

/**
 * @classdesc Abstract Block class that contains Block information, Tool name and Tool class instance
 * @property {BlockToolAdapter} tool - Tool instance
 * @property {HTMLElement} holder - Div element that wraps block content with Tool's content.
 * @property {HTMLElement} pluginsContent - HTML content that returns by Tool's render function
 */
export class Block extends EventsDispatcher<BlockEvents> {

  /**
   * Block unique identifier
   */
  public id: string;

  /**
   * Parent block id for hierarchical structure (Notion-like flat-with-references model).
   * Null if this is a root-level block.
   */
  public get parentId(): string | null {
    return this.parentIdValue;
  }

  public set parentId(parentId: string | null) {
    if (this.parentIdValue !== parentId) {
      const previous = this.parentIdValue;

      this.parentIdValue = parentId;
      noteParentChange(this, previous);
    }
  }

  private parentIdValue: string | null = null;

  /**
   * Array of child block ids (Notion-like flat-with-references model).
   * Empty array if block has no children.
   */
  public contentIds: string[];

  /**
   * Timestamp of the last edit (ms since epoch). Updated by BlockManager on
   * mutation. Stays `undefined` for a block that was only loaded or created but
   * never edited — a load is not an edit, and minting a stamp here made every
   * save() emit a key the loaded document never had.
   */
  public lastEditedAt: number | undefined;

  /**
   * Timestamp of this Block instance's construction (ms since epoch). Never
   * persisted — it exists so the block-settings "Last edited" footer still has
   * a date for a block that has not been edited yet.
   */
  public readonly createdAt: number = Date.now();

  /** ID of the user who last edited. Updated by BlockManager on mutation. */
  public lastEditedBy: string | null;

  /** The agent that made the last edit with `lastEditedBy`. Updated with it. */
  public lastEditedWith: string | null;

  /**
   * The persisted creation stamp the block was loaded with. Distinct from
   * `createdAt` above, which is this instance's construction time and never
   * saved. A block made in this editor gets its stamp in the document instead
   * (YjsManager.addBlock), so the saver reads the document first.
   */
  public readonly creation: { createdAt?: number; createdBy?: string; createdWith?: string };

  /** Forget who made and last edited this block (it is now inside an anonymous answer). */
  public unsign(): void {
    this.lastEditedBy = null;
    this.lastEditedWith = null;
    Reflect.deleteProperty(this.creation, 'createdBy');
    Reflect.deleteProperty(this.creation, 'createdWith');
  }

  /**
   * Block Tool`s name
   */
  public readonly name: string;

  /**
   * Instance of the Tool Block represents
   */
  public readonly tool: BlockToolAdapter;

  /**
   * Not page content (a comment thread): its tool declares `isAnnotation`, or
   * it is the stub standing in for a built-in annotation type this editor did
   * not register. Core hides it and every reader of children skips it.
   */
  public readonly isAnnotation: boolean;

  /**
   * User Tool configuration
   */
  public readonly settings: ToolConfig;

  /**
   * Wrapper for Block`s content
   */
  public readonly holder: HTMLDivElement;

  /**
   * Tunes used by Tool
   */
  public readonly tunes: ToolsCollection<BlockTuneAdapter>;

  /**
   * Tool's user configuration
   */
  public readonly config: ToolConfig;

  /**
   * Tool class instance
   */
  private readonly toolInstance: IBlockTool;

  /**
   * Manages block tunes
   */
  private readonly tunesManager: TunesManager;

  /** Input listeners and what else waits for the page. Null when done at once. */
  private lateSetup: SliceTask | null = null;

  private readonly afterSetup: Array<() => void> = [];

  /**
   * Promise that resolves when the block is ready (rendered)
   */
  public ready: Promise<void>;

  /**
   * Common blok event bus
   */
  private readonly blokEventBus: EventsDispatcher<BlokEventMap> | null = null;

  /**
   * Manages input elements within the block
   */
  private readonly inputManager: InputManager;

  /**
   * Handles mutation observation and filtering
   */
  private readonly mutationHandler: MutationHandler;

  /**
   * Current block API interface
   */
  private readonly blockAPI: BlockAPIInterface;

  /**
   * Current read-only state of the block
   */
  private readOnly: boolean;

  /**
   * Cleanup function for draggable behavior
   */
  private draggableCleanup: (() => void) | null = null;

  /**
   * Callbacks to invoke at the top of destroy(). External subscribers
   * (e.g. an in-flight drag) register here so they can cancel themselves
   * when the Block instance they hold becomes invalid — preventing stale
   * Block references from reaching drop handlers mid-drag.
   */
  private destroyCallbacks: Set<() => void> = new Set();

  /**
   * Manages tool element composition and rendering
   */
  private readonly toolRenderer: ToolRenderer;

  /**
   * Manages block visual state including stretched mode
   */
  private readonly styleManager: StyleManager;

  /**
   * Manages block selection logic including fake cursor
   */
  private readonly selectionManager: SelectionManager;

  /**
   * Manages data extraction, caching, and in-place updates
   */
  private readonly dataPersistenceManager: DataPersistenceManager;


  /**
   * @param options - block constructor options
   * @param [options.id] - block's id. Will be generated if omitted.
   * @param options.data - Tool's initial data
   * @param options.tool — block's tool
   * @param options.api - Blok API module for pass it to the Block Tunes
   * @param options.readOnly - Read-Only flag
   * @param [options.parentId] - parent block id for hierarchical structure
   * @param [options.contentIds] - array of child block ids
   * @param [options.origin] - why the Block is being constructed (creation vs restore); defaults to 'api'
   * @param [eventBus] - Blok common event bus. Allows to subscribe on some Blok events. Could be omitted when "virtual" Block is created. See BlocksAPI@composeBlockData.
   */
   constructor({
    id = generateBlockId(),
    data,
    tool,
    api,
    readOnly,
    tunesData,
    parentId,
    contentIds,
    bindMutationWatchersImmediately = false,
    lastEditedAt,
    lastEditedBy,
    lastEditedWith,
    createdAt,
    createdBy,
    createdWith,
    origin = 'api',
    replaySource,
  }: BlockConstructorOptions, eventBus?: EventsDispatcher<BlokEventMap>) {
    super();

    // Use the provided id as-is; generate a new one only when the id is empty
    // or a non-string (wire DTOs may carry `id: null` — the parameter default
    // above covers `undefined` only)
    const validatedId = typeof id === 'string' && id !== '' ? id : generateBlockId();

    // Set basic properties
    this.name = tool.name;
    this.isAnnotation = tool.isAnnotation || (tool.name === 'stub' && isAnnotationType((data as { savedData?: { type?: unknown } } | undefined)?.savedData?.type));
    this.id = validatedId;
    this.parentId = parentId ?? null;
    // Copy: contentIds is mutated in place (push/splice) by hierarchy ops and
    // must never alias a caller-owned (possibly frozen) array. Array-checked
    // rather than undefined-checked: wire DTOs serialize an absent `content` as
    // `null`, and spreading that throws.
    this.contentIds = Array.isArray(contentIds) ? [ ...contentIds ] : [];
    this.lastEditedAt = lastEditedAt;
    this.lastEditedBy = lastEditedBy ?? null;
    this.lastEditedWith = lastEditedWith ?? null;
    this.creation = {
      ...(typeof createdAt === 'number' ? { createdAt } : {}),
      ...(typeof createdBy === 'string' ? { createdBy } : {}),
      ...(typeof createdWith === 'string' ? { createdWith } : {}),
    };
    this.settings = tool.settings;
    this.config = this.settings;
    this.blokEventBus = eventBus || null;
    this.blockAPI = new BlockAPI(this, api);

    this.readOnly = readOnly;
    this.tool = tool;
    this.toolInstance = tool.create(data, this.blockAPI, readOnly, origin, replaySource);
    this.tunes = tool.tunes;

    // Initialize tunes manager (needed by ToolRenderer)
    this.tunesManager = new TunesManager(this.tunes, tunesData, this.blockAPI);

    // Initialize ToolRenderer to create the DOM structure
    this.toolRenderer = new ToolRenderer(
      this.toolInstance,
      this.name,
      this.id,
      this.tunesManager,
      this.config
    );

    // Compose the block and get the holder
    this.holder = this.toolRenderer.compose();
    registerBlockHolder(this.holder, this);
    this.ready = this.toolRenderer.ready;
    // Now, not only when ready: a stamp written after the page was styled
    // restyles the whole block.
    this.syncContentDirection();

    // Not page content: its owner draws it elsewhere (a row's comments).
    if (this.isAnnotation) {
      this.holder.hidden = true;
      this.holder.setAttribute(DATA_ATTR.annotation, '');
    }

    // Initialize StyleManager with holder and content element
    this.styleManager = new StyleManager(
      this.holder,
      this.toolRenderer.contentElement,
      tool.frameRadius
    );

    // Initialize SelectionManager with dependencies
    this.selectionManager = new SelectionManager(
      this.holder,
      () => this.toolRenderer.contentElement,
      () => this.styleManager.stretched,
      this.blokEventBus,
      this.styleManager
    );

    // Initialize input manager (needed by DataPersistenceManager)
    this.inputManager = new InputManager(
      this.holder,
      () => this.didMutated()
    );

    // Initialize mutation handler
    this.mutationHandler = new MutationHandler(
      () => this.toolRenderer.toolRenderedElement,
      this.blokEventBus,
      (mutations) => this.didMutated(mutations),
      this.holder
    );

    // Initialize DataPersistenceManager
    this.dataPersistenceManager = new DataPersistenceManager(
      this.toolInstance,
      () => this.toolRenderer.toolRenderedElement,
      this.tunesManager,
      this.name,
      () => this.isEmpty,
      this.inputManager,
      () => this.call(BlockToolAPI.UPDATED),
      () => {
        this.toggleInputsEmptyMark();
        this.joinTouchingMarks();
      },
      data,
      tunesData
    );

    // Read-only blocks watch nothing. The mutation watcher starts at once: a
    // tool mutation before it is lost, and subscribing is one array push.
    // Input listeners query the DOM, so on load they wait for idle.
    if (!readOnly) {
      this.mutationHandler.watch();

      const bindEvents = (): void => {
        this.inputManager.addInputEvents();
        this.toggleInputsEmptyMark();
      };

      if (bindMutationWatchersImmediately) {
        bindEvents();
      } else {
        const setUp = (): void => {
          bindEvents();
          this.afterSetup.splice(0).forEach((run) => run());
        };

        this.lateSetup = eventBus === undefined ? whenIdle(setUp, WAIT_MS) : setupSlicesOf(eventBus).add(setUp);
      }
    }

    void this.ready.then(() => {
      this.hydrateInlineTools();
      this.syncContentDirection();
      this.joinTouchingMarks();
    });
  }

  /**
   * Runs `run` together with this block's own late setup, or now if that is done.
   * @param run - work that can wait as long as the input listeners can
   */
  public whenSetUp(run: () => void): void {
    if (this.lateSetup?.pending === true) {
      this.afterSetup.push(run);
    } else {
      run();
    }
  }

  /**
   * Finish the late setup now: a person is about to act in this block.
   */
  public finishSetup(): void {
    this.lateSetup?.finishNow();
  }

  /**
   * Rebuild the derived DOM of every inline tool that declares a `hydrate`
   * hook, over this block's rendered tool element.
   *
   * A mark whose display is GENERATED from a source it persists (the equation's
   * KaTeX, rendered from `data-latex`) only ever shows that source as text
   * unless something regenerates it after a render — the sanitizer deliberately
   * drops the generated markup, since it is derived. This is that step, and it
   * runs on every path that builds a block, so a document reads the same whether
   * it was just typed, loaded, pasted or restored by undo.
   *
   * Hooks own their own mutation contract (`data-blok-mutation-free`), so
   * regenerating is not reported as an edit. A throwing or rejecting hook is
   * logged and ignored: a mark that cannot render must not break the block.
   */
  private hydrateInlineTools(): void {
    const root = this.toolRenderer.toolRenderedElement;

    if (root === null) {
      return;
    }

    syncAnnotationFocus(root, this.readOnly);

    for (const inlineTool of this.tool.inlineTools.values()) {
      const hydrate = inlineTool.hydrate;

      if (hydrate === undefined) {
        continue;
      }

      try {
        Promise.resolve(hydrate(root)).catch((error: unknown) => {
          log(`${inlineTool.name}: hydrate() failed: %o`, 'warn', error);
        });
      } catch (error) {
        log(`${inlineTool.name}: hydrate() threw: %o`, 'warn', error);
      }
    }
  }

  /**
   * Makes this block draggable using the provided drag handle element
   * Called by the toolbar when it moves to this block
   * @param dragHandle - The element to use as the drag handle
   * @param dragManager - DragManager instance to handle drag operations
   */
  public setupDraggable(dragHandle: HTMLElement, dragManager: Pick<DragController, 'setupDragHandle'>): void {
    /** Clean up any existing draggable */
    this.cleanupDraggable();

    /** Set up drag handling via DragManager (pointer-based, not native HTML5 drag) */
    const surfaces = findAllOwn(this.holder, `[${DATA_ATTR.dragSurface}]`).filter((element): element is HTMLElement => element instanceof HTMLElement);
    const cleanups = [dragHandle, ...surfaces].map(handle => dragManager.setupDragHandle(handle, this));

    this.draggableCleanup = (): void => cleanups.forEach(cleanup => cleanup());
  }

  /**
   * Cleans up the draggable behavior
   * Called when the toolbar moves away from this block
   */
  public cleanupDraggable(): void {
    if (this.draggableCleanup) {
      this.draggableCleanup();
      this.draggableCleanup = null;
    }
  }

  /**
   * Calls Tool's method
   *
   * Method checks tool property {MethodName}. Fires method with passes params If it is instance of Function
   * @param {string} methodName - method to call
   * @param {object} params - method argument
   */
  public call(methodName: string, params?: Record<string, unknown>): void {
    /**
     * call Tool's method with the instance context
     */
    const method = (this.toolInstance as unknown as Record<string, unknown>)[methodName];

    if (!isFunction(method)) {
      return;
    }

    try {

      method.call(this.toolInstance, params);
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : String(e);

      log(`Error during '${methodName}' call: ${errorMessage}`, 'error');
    }
  }

  /** Whether the tool has this method, which {@link call} would run. */
  public has(methodName: string): boolean {
    return isFunction((this.toolInstance as unknown as Record<string, unknown>)[methodName]);
  }

  /** True when the tool asks before its block menu Delete removes it. */
  public get asksBeforeDelete(): boolean {
    return isFunction((this.toolInstance as unknown as Record<string, unknown>).confirmDelete);
  }

  /**
   * The tool's answer to its delete question; yes when it asks nothing or the question fails.
   * @param blockIds - the top blocks the delete removes, this one among them
   */
  public async confirmDelete(blockIds: string[] = [this.id]): Promise<boolean> {
    const method = (this.toolInstance as unknown as Record<string, unknown>).confirmDelete;

    if (!isFunction(method)) {
      return true;
    }
    try {
      const answer: unknown = await method.call(this.toolInstance, blockIds);

      return answer !== false;
    } catch (e) {
      log(`Error during 'confirmDelete' call: ${e instanceof Error ? e.message : String(e)}`, 'error');

      return true;
    }
  }

  /** Whether the tool has content to leave out (BlockTool.contentBlockIds), even when it has none now. */
  public get hasContentBlocks(): boolean {
    return isFunction((this.toolInstance as unknown as Record<string, unknown>).contentBlockIds);
  }

  /** The blocks under this one that "Duplicate without content" leaves out; [] when none or the call throws. */
  public contentBlockIds(): string[] {
    const method = (this.toolInstance as unknown as Record<string, unknown>).contentBlockIds;

    if (!isFunction(method)) {
      return [];
    }
    try {
      const ids: unknown = method.call(this.toolInstance);

      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch (e) {
      log(`Error during 'contentBlockIds' call: ${e instanceof Error ? e.message : String(e)}`, 'error');

      return [];
    }
  }

  /** The tool's buttons for the page header row; [] when it has none or the call throws. */
  public pageHeaderActions(): PageHeaderAction[] {
    const method = (this.toolInstance as unknown as Record<string, unknown>).pageHeaderActions;

    if (!isFunction(method)) {
      return [];
    }
    try {
      const actions: unknown = method.call(this.toolInstance);

      return Array.isArray(actions) ? actions.filter(isPageHeaderAction) : [];
    } catch (e) {
      log(`Error during 'pageHeaderActions' call: ${e instanceof Error ? e.message : String(e)}`, 'error');

      return [];
    }
  }

  /**
   * Call plugins merge method
   * @param {BlockToolData} data - data to merge
   */
  public async mergeWith(data: BlockToolData): Promise<void> {
    if (!isFunction(this.toolInstance.merge)) {
      throw new Error(`Block tool "${this.name}" does not support merging`);
    }

    await this.toolInstance.merge(data);
  }

  /**
   * Returns the horizontal offset of the content at the hovered element.
   * Delegates to the tool's getContentOffset method if implemented.
   *
   * @param hoveredElement - The element that is currently being hovered
   * @returns Physical left/right insets in px, or undefined if no offset should be applied
   */
  public getContentOffset(hoveredElement: Element): { left: number; right?: number } | undefined {
    if (typeof this.toolInstance.getContentOffset === 'function') {
      return this.toolInstance.getContentOffset(hoveredElement);
    }

    return undefined;
  }

  /**
   * Returns the element that the toolbar should vertically center on.
   * Delegates to the tool's getToolbarAnchorElement method if implemented.
   *
   * @returns The anchor element, or undefined if the tool does not provide one
   */
  public getToolbarAnchorElement(): HTMLElement | undefined {
    if (typeof this.toolInstance.getToolbarAnchorElement === 'function') {
      return this.toolInstance.getToolbarAnchorElement();
    }

    return undefined;
  }

  /**
   * Runs the tool's `onNavigationEnter` for Enter on the selected block (RULES K7).
   *
   * @param event - the Enter keydown
   * @returns true only when the tool says it handled the key
   */
  public onNavigationEnter(event: KeyboardEvent): boolean {
    return this.askKeyHook('onNavigationEnter', event);
  }

  /**
   * Runs the tool's `onNavigationActivate` for Cmd/Ctrl+Enter on the selected block (RULES K9).
   * @param event - the keydown
   * @returns true only when the tool acted
   */
  public onNavigationActivate(event: KeyboardEvent): boolean {
    const own = (this.toolInstance as unknown as Record<string, unknown>).onNavigationActivate;

    if (typeof own === 'function') {
      return this.askKeyHook('onNavigationActivate', event);
    }

    // Cmd+Enter reached onNavigationEnter before this hook existed; an older tool keeps that.
    // Never in read-only: that hook opens the block's editor.
    return !this.readOnly && this.askKeyHook('onNavigationEnter', event);
  }

  /**
   * Runs the tool's `onNavigationEscape` for Escape from a caret inside one of its children (RULES C6).
   * @param event - the Escape keydown
   * @returns true only when the tool took the key
   */
  public onNavigationEscape(event: KeyboardEvent): boolean {
    return this.askKeyHook('onNavigationEscape', event);
  }

  /**
   * Runs the tool's `onNavigationFullScreen` for Space on the selected block (RULES K3).
   * @returns true only when it opened
   */
  public onNavigationFullScreen(): boolean {
    return this.askKeyHook('onNavigationFullScreen');
  }

  /**
   * Runs the tool's `onNavigationStep` for Up/Down into rows the tool draws itself (RULES C8).
   * @param move - what the arrow asks
   * @returns true only when the tool acted, or for `holds`, holds a pick
   */
  public onNavigationStep(move: NavigationStep): boolean {
    return this.askKeyHook('onNavigationStep', move);
  }

  /**
   * Calls an optional tool hook for a key on the selected block.
   * @param name - the hook
   * @param event - the key that asked, if any
   */
  private askKeyHook(name: 'onNavigationEnter' | 'onNavigationActivate' | 'onNavigationEscape' | 'onNavigationFullScreen' | 'onNavigationStep', event?: KeyboardEvent | NavigationStep): boolean {
    const hook: unknown = (this.toolInstance as unknown as Record<string, unknown>)[name];

    if (typeof hook !== 'function') {
      return false;
    }

    try {
      // A plain-JS tool may return anything; only a real true counts.
      const handled: unknown = hook.call(this.toolInstance, event);

      return handled === true;
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : String(e);

      log(`Error during '${name}' call: ${errorMessage}`, 'error');

      return false;
    }
  }

  /**
   * Extracts data from Block
   * Groups Tool's save processing time
   * @returns {object}
   */
  public async save(): Promise<undefined | BlockSaveResult> {
    return this.withBlockId(await this.dataPersistenceManager.save());
  }

  /**
   * {@link save} without awaiting, for a save that must finish inside the caller.
   * @returns the saved data, or NOT_SYNC when the tool's save() returned a promise
   */
  public saveSync(): undefined | BlockSaveResult | typeof NOT_SYNC {
    const result = this.dataPersistenceManager.saveSync();

    return result === NOT_SYNC ? NOT_SYNC : this.withBlockId(result);
  }

  /**
   * @param result - what the persistence manager extracted
   */
  private withBlockId(result: undefined | BlockSaveResult): undefined | BlockSaveResult {
    // Override id with the actual block id
    return result === undefined ? undefined : { ...result, id: this.id };
  }

  /**
   * Uses Tool's validation method to check the correctness of output data
   * Tool's validation method is optional
   * @description Method returns true|false whether data passed the validation or not
   * @param {BlockToolData} data - data to validate
   * @returns {Promise<boolean>} valid
   */
  public async validate(data: BlockToolData): Promise<boolean> {
    return this.dataPersistenceManager.validate(data);
  }

  /**
   * {@link validate} without awaiting.
   * @param data - data to validate
   * @returns the verdict, or NOT_SYNC when the tool's validate() returned a promise
   */
  public validateSync(data: BlockToolData): boolean | typeof NOT_SYNC {
    return this.dataPersistenceManager.validateSync(data);
  }

  /**
   * Returns data to render in Block Tunes menu.
   * Splits block tunes into 2 groups: block specific tunes and common tunes
   */
  public getTunes(renderContext?: BlockTuneRenderContext): {
      toolTunes: PopoverItemParams[];
      commonTunes: PopoverItemParams[];
      } {
    /** Tool's tunes: may be defined as return value of optional renderSettings method */
    const tunesDefinedInTool = typeof this.toolInstance.renderSettings === 'function' ? this.toolInstance.renderSettings() : [];

    return this.tunesManager.getMenuConfig(tunesDefinedInTool, renderContext);
  }

  /**
   * Update current input index with selection anchor node
   */
  public updateCurrentInput(): void {
    this.inputManager.updateCurrentInput();
  }

  /**
   * True while a derived change (see `dispatchChange`) is being reported to
   * this block's listeners.
   */
  public isDerivedChange = false;

  /** While `isDerivedChange`: the data keys the change was worked out from. */
  public derivedFrom: readonly string[] = [];

  /** True while a change dispatched with `edit: false` is being reported. */
  public isNonEditChange = false;

  /** True while a change from `dispatchChange` (not a DOM mutation) is being reported. */
  public isDispatchedChange = false;

  /** True while a change is being reported that no save can see: see `drawStyles`. */
  public isDrawnOnlyChange = false;

  /** True while `dispatchChange` reports a change that touched no text. */
  private isTextUnchanged = false;

  /**
   * Allows to say Blok that Block was changed. Used to manually trigger Blok's 'onChange' callback
   * Can be useful for block changes invisible for blok core.
   * @param options - change options
   * @param options.derived - the tool worked the data out itself; it is not an undo step
   * @param options.from - with `derived`: the data keys it was worked out from
   * @param options.edit - false: an undo step, but not an edit (no lastEditedAt/By stamp)
   * @param options.textUnchanged - no input gained or lost text, so none is read again
   */
  public dispatchChange(options?: { derived?: boolean; from?: readonly string[]; edit?: boolean; textUnchanged?: boolean }): void {
    this.isDerivedChange = options?.derived === true;
    this.derivedFrom = this.isDerivedChange ? options?.from ?? [] : [];
    this.isNonEditChange = options?.edit === false;
    this.isDispatchedChange = true;
    this.isTextUnchanged = options?.textUnchanged === true;

    try {
      this.didMutated();
    } finally {
      this.isDispatchedChange = false;
      this.isTextUnchanged = false;
      this.isDerivedChange = false;
      this.derivedFrom = [];
      this.isNonEditChange = false;
    }
  }

  /**
   * Updates the block's data in-place without destroying the DOM element.
   * This preserves focus and caret position during updates like undo/redo.
   *
   * @param newData - the new data to apply to the block
   * @returns true if the update was performed in-place, false if a full re-render is needed
   */
  public async setData(newData: BlockToolData): Promise<boolean> {
    const applied = await this.dataPersistenceManager.setData(newData);

    if (applied) {
      // The Tool just rewrote its own DOM from the new data, so anything a mark
      // derives from that data (an equation's rendering) is gone with the old
      // markup. Same reason the constructor hydrates — this is the in-place
      // update path (undo/redo, a controlled host, api.blocks.update), which
      // deliberately does NOT recompose the Block.
      // The Tool may also have swapped its root (the table does). Two swaps in
      // one observer batch leave the mutation path holding a detached root,
      // and then no later edit of the block reaches didMutated.
      const root = this.toolRenderer.toolRenderedElement;

      if (root !== null && !this.holder.contains(root)) {
        this.toolRenderer.refreshToolRootElement(this.holder);
        this.inputManager.dropCache();
      }
      this.hydrateInlineTools();
      this.syncContentDirection();
    }

    return applied;
  }

  /**
   * Register a callback to be invoked when this Block is destroyed.
   * Returns an unregister function.
   *
   * Used by DragController to cancel an in-flight drag when its source
   * block is replaced (Yjs remote update, blockManager.update, tool
   * conversion, etc). Without this hook, the state machine would hold
   * a stale Block reference and drop the wrong block on mouseup.
   * @param callback - Function to call during destroy()
   * @returns Unregister function
   */
  public addDestroyCallback(callback: () => void): () => void {
    this.destroyCallbacks.add(callback);

    return (): void => {
      this.destroyCallbacks.delete(callback);
    };
  }

  /**
   * Call Tool instance destroy method
   */
  public destroy(): void {
    // Notify external subscribers FIRST — before any state is torn down —
    // so listeners (e.g. DragController) can cancel cleanly while the
    // Block is still consistent. Copy to a local list so a callback that
    // unregisters itself doesn't mutate the set during iteration.
    const callbacks = Array.from(this.destroyCallbacks);

    this.destroyCallbacks.clear();
    callbacks.forEach((cb) => cb());

    this.lateSetup?.cancel();
    this.toolRenderer.destroy();
    this.mutationHandler.destroy();
    this.inputManager.destroy();
    this.tunesManager.destroy();

    /** Clean up drag and drop */
    if (this.draggableCleanup) {
      this.draggableCleanup();
      this.draggableCleanup = null;
    }

    super.destroy();

    if (isFunction(this.toolInstance.destroy)) {
      this.toolInstance.destroy();
    }
  }

  /**
   * Toggle read-only mode in place without destroying the block.
   * Updates internal managers and notifies the tool if it supports in-place toggle.
   * @param state - new read-only state
   */
  public setReadOnly(state: boolean): void {
    if (this.readOnly === state) {
      return;
    }

    this.readOnly = state;

    const root = this.toolRenderer.toolRenderedElement;

    if (state) {
      this.inputManager.removeInputEvents();
      this.mutationHandler.unwatch();
    }

    // While nothing watches: the attribute writes must not read as an edit.
    if (root !== null) {
      syncAnnotationFocus(root, state);
    }

    if (!state) {
      this.inputManager.addInputEvents();
      this.mutationHandler.watch();
    }

    if (typeof (this.toolInstance as unknown as { setReadOnly?: unknown }).setReadOnly === 'function') {
      (this.toolInstance as unknown as { setReadOnly: (s: boolean) => void }).setReadOnly(state);
    }

    // Which elements count as text depends on the mode.
    this.syncContentDirection();
  }

  /**
   * Update the block's placeholder in place (reactive editor.placeholder API).
   * Delegates to the tool instance if it implements `setPlaceholder`. No-op otherwise.
   * @param value - new placeholder text, false to clear it, undefined for the tool's default
   */
  public setPlaceholder(value: string | false | undefined): void {
    const tool = this.toolInstance as unknown as { setPlaceholder?: (v: string | false | undefined) => void };

    if (typeof tool.setPlaceholder === 'function') {
      tool.setPlaceholder(value);
    }
  }

  /**
   * Tool could specify several entries to be displayed at the Toolbox (for example, "Heading 1", "Heading 2", "Heading 3")
   * This method returns the entry that is related to the Block (depended on the Block data)
   */
  public async getActiveToolboxEntry(): Promise<ToolboxConfigEntry | undefined> {
    const toolboxSettings = this.tool.toolbox;

    if (!toolboxSettings) {
      return undefined;
    }

    /**
     * If Tool specifies just the single entry, treat it like an active
     */
    if (toolboxSettings.length === 1) {
      return Promise.resolve(toolboxSettings[0]);
    }

    /**
     * If we have several entries with their own data overrides,
     * find those who matches some current data property
     *
     * Example:
     *  Tools' toolbox: [
     *    {title: "Heading 1", data: {level: 1} },
     *    {title: "Heading 2", data: {level: 2} }
     *  ]
     *
     *  the Block data: {
     *    text: "Heading text",
     *    level: 2
     *  }
     *
     *  that means that for the current block, the second toolbox item (matched by "{level: 2}") is active
     */
    const blockData = await this.data;

    return toolboxSettings.find((item) => {
      return item.data !== undefined && isSameBlockData(item.data, blockData);
    });
  }

  /**
   * Exports Block data as string using conversion config
   */
  public async exportDataAsString(): Promise<string> {
    return this.dataPersistenceManager.exportDataAsString(this.tool.conversionConfig ?? {});
  }

  /**
   * Find and return all editable elements (contenteditable and native inputs) in the Tool HTML
   */
  public get inputs(): HTMLElement[] {
    return this.inputManager.inputs;
  }

  /**
   * Return current Tool's input
   * If Block doesn't contain inputs, return undefined
   */
  public get currentInput(): HTMLElement | undefined {
    return this.inputManager.currentInput;
  }

  /**
   * Returns the current input index (for caret restoration)
   */
  public get currentInputIndex(): number {
    return this.inputManager.currentInputIndex;
  }

  /**
   * Set input index to the passed element
   * @param element - HTML Element to set as current input
   */
  public set currentInput(element: HTMLElement | undefined) {
    this.inputManager.currentInput = element;
  }

  /**
   * Return first Tool's input
   * If Block doesn't contain inputs, return undefined
   */
  public get firstInput(): HTMLElement | undefined {
    return this.inputManager.firstInput;
  }

  /**
   * Return last Tool's input
   * If Block doesn't contain inputs, return undefined
   */
  public get lastInput(): HTMLElement | undefined {
    return this.inputManager.lastInput;
  }

  /**
   * Return next Tool's input or undefined if it doesn't exist
   * If Block doesn't contain inputs, return undefined
   */
  public get nextInput(): HTMLElement | undefined {
    return this.inputManager.nextInput;
  }

  /**
   * Return previous Tool's input or undefined if it doesn't exist
   * If Block doesn't contain inputs, return undefined
   */
  public get previousInput(): HTMLElement | undefined {
    return this.inputManager.previousInput;
  }

  /**
   * Get Block's JSON data
   * @returns {object}
   */
  public get data(): Promise<BlockToolData> {
    return this.dataPersistenceManager.data;
  }

  /**
   * Returns last successfully extracted block data
   */
  public get preservedData(): BlockToolData {
    return this.dataPersistenceManager.preservedData;
  }

  /**
   * Returns last successfully extracted tune data
   */
  public get preservedTunes(): { [name: string]: BlockTuneData } {
    return this.dataPersistenceManager.preservedTunes;
  }

  /**
   * Returns tool's sanitizer config
   * @returns {object}
   */
  public get sanitize(): SanitizerConfig {
    return this.tool.sanitizeConfig;
  }

  /**
   * is block mergeable
   * We plugin have merge function then we call it mergeable
   * @returns {boolean}
   */
  public get mergeable(): boolean {
    return isFunction(this.toolInstance.merge);
  }

  /**
   * If Block contains inputs, it is focusable
   */
  public get focusable(): boolean {
    return this.inputs.length !== 0;
  }

  /**
   * Check block for emptiness
   * @returns {boolean}
   */
  public get isEmpty(): boolean {
    // Callers replace or remove an empty block, and replace strands a block's children.
    if (this.contentIds.length > 0) {
      return false;
    }

    /**
     * No `ignoreChars`: `$.isNodeEmpty` strips EVERY occurrence of the ignored
     * substring before measuring, so tolerating '/' made any slash-only block
     * ("/", "//") report empty — which the Saver's single-empty-default-block
     * short-circuit then discarded as `{ blocks: [] }`. The slash-command flow
     * that motivated the tolerance (cd29c52e, from upstream Editor.js) no
     * longer needs it: Toolbox decides in-place replacement from
     * `blockHasOnlySlashQuery`/`slashQuerySpan`, not from `isEmpty`.
     */
    // The text answers first: looking for media walks the whole block.
    return isContentEmpty(this.pluginsContent)
      // Not `hasMedia`: a checklist's checkbox is an <input> but is chrome, not content.
      && !hasContentMatching(this.holder, MEDIA_SELECTOR);
  }

  /**
   * Check if block has a media content such as images, iframe and other
   * @returns {boolean}
   */
  public get hasMedia(): boolean {
    return !!this.holder.querySelector(MEDIA_SELECTOR);
  }

  /**
   * Set selected state
   * We don't need to mark Block as Selected when it is empty
   * @param {boolean} state - 'true' to select, 'false' to remove selection
   */
  public set selected(state: boolean) {
    this.selectionManager.selected = state;
  }

  /**
   * Returns True if it is Selected
   * @returns {boolean}
   */
  public get selected(): boolean {
    return this.selectionManager.selected;
  }

  /** Whether the tool can ever say that it is read-only. {@link readOnlyAskers} lists these blocks. */
  public get canBeReadOnly(): boolean {
    const { isReadOnly } = this.toolInstance;

    return isFunction(isReadOnly) && Reflect.get(isReadOnly, NEVER_READ_ONLY) !== true;
  }

  /** The tool's own read-only answer (BlockTool.isReadOnly). Ancestors are not asked here. */
  public get toolReadOnly(): boolean {
    return this.askTool('isReadOnly');
  }

  /** The tool's answer for its own data only (BlockTool.isDataReadOnly). */
  public get toolDataReadOnly(): boolean {
    return this.askTool('isDataReadOnly');
  }

  /** The tool's lock (BlockTool.isLocked). */
  public get toolLocked(): boolean {
    return this.askTool('isLocked');
  }

  /** A missing answer is false, a throw is true. */
  private askTool(method: 'isReadOnly' | 'isDataReadOnly' | 'isLocked'): boolean {
    const answer = this.toolInstance[method];

    if (!isFunction(answer)) {
      return false;
    }
    try {
      return answer.call(this.toolInstance);
    } catch {
      return true;
    }
  }

  /**
   * Set stretched state
   * @param {boolean} state - 'true' to enable, 'false' to disable stretched state
   */
  public setStretchState(state: boolean): void {
    this.styleManager.setStretchState(state, this.selected);
  }

  /**
   * Backward-compatible setter for stretched state
   * @param state - true to enable, false to disable stretched state
   */
  public set stretched(state: boolean) {
    this.setStretchState(state);
  }

  /**
   * Return Block's stretched state
   * @returns {boolean}
   */
  public get stretched(): boolean {
    return this.styleManager.stretched;
  }


  /** Whether the tool's element is in place. False while a tool draws itself later. */
  public get isDrawn(): boolean {
    return this.toolRenderer.toolRenderedElement !== null;
  }

  /**
   * Returns Plugins content
   * @returns {HTMLElement}
   */
  public get pluginsContent(): HTMLElement {
    return this.toolRenderer.pluginsContent;
  }

  /**
   * Is fired when DOM mutation has been happened
   * @param mutationsOrInputEvent - actual changes
   *   - MutationRecord[] - any DOM change
   *   - InputEvent — <input> change (from InputManager callback)
   *   - undefined — manual triggering of block.dispatchChange()
   */
  private readonly didMutated = (mutationsOrInputEvent: MutationRecord[] | InputEvent | undefined = undefined): void => {
    const result = this.mutationHandler.handleMutation(mutationsOrInputEvent);

    if (result.newToolRoot) {
      // Update the tool renderer's reference to the new root element
      this.toolRenderer.toolRenderedElement = result.newToolRoot;
    }

    if (result.isDrawnOnly) {
      this.reportDrawnChange();

      return;
    }

    this.inputManager.dropCache();

    if (!result.shouldFireUpdate) {
      return;
    }

    this.inputManager.updateCurrentInput();
    if (!this.isTextUnchanged) {
      this.toggleInputsEmptyMark();
    }
    this.joinTouchingMarks();
    this.syncContentDirection();
    this.call(BlockToolAPI.UPDATED);
    this.emit('didMutated', this);
  };

  /** Listeners hear of it like of any change. Nothing is read again: no input and no text changed. */
  private reportDrawnChange(): void {
    this.isDrawnOnlyChange = true;

    try {
      this.call(BlockToolAPI.UPDATED);
      this.emit('didMutated', this);
    } finally {
      this.isDrawnOnlyChange = false;
    }
  }

  /**
   * Remove redactor dom change event listener.
   * Can be called to stop watching mutations before destroying the block.
   */
  public unwatchBlockMutations(): void {
    this.mutationHandler.unwatch();
  }

  /**
   * Re-arm block mutation watching after a temporary unwatchBlockMutations()
   * (e.g. the Toolbox suppresses mutation events while its popover is open and
   * must restore them on close — otherwise the block never emits didMutated
   * again and consumers like toolbar positioning go permanently stale).
   * No-op in read-only mode (setReadOnly manages watching there) and when
   * already watching (the handler is idempotent).
   */
  public watchBlockMutations(): void {
    if (this.readOnly) {
      return;
    }

    this.mutationHandler.watch();
  }

  /**
   * Refreshes the reference to the tool's root element by inspecting the block content.
   * Call this after operations (like onPaste) that might cause the tool to replace its element,
   * especially when mutation observers haven't been set up yet.
   */
  public refreshToolRootElement(): void {
    this.toolRenderer.refreshToolRootElement(this.holder);
    this.inputManager.dropCache();
    // The tool just replaced or rewrote its element (this is the post-onPaste
    // hook), so marks with derived DOM have to be rebuilt over what it wrote.
    this.hydrateInlineTools();
    this.syncContentDirection();
  }

  /**
   * Stamp the content element's `dir` from the block's own text. Every path
   * that changes a block's text (render, typing, paste, setData from undo,
   * redo and remote updates) calls this, so it is the one place to change.
   */
  private syncContentDirection(): void {
    const { contentElement, toolRenderedElement } = this.toolRenderer;

    if (contentElement === null || toolRenderedElement === null) {
      return;
    }

    syncContentDirection(contentElement, toolRenderedElement, this.holder, this.readOnly);
  }

  /**
   * Mark inputs with 'data-blok-empty' attribute with the empty state
   */
  private toggleInputsEmptyMark(): void {
    this.inputs.forEach(toggleEmptyMark);
  }

  /**
   * Square the shared edge of background fills that touch.
   */
  private joinTouchingMarks(): void {
    const { toolRenderedElement } = this.toolRenderer;

    if (toolRenderedElement !== null) {
      joinTouchingMarks(toolRenderedElement);
    }
  }
}
