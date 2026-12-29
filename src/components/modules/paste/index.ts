import { Module } from '../../__module';
import { Dom as dom$ } from '../../dom';
import { findOwn } from '../../utils/own-element';
import { BlocksCutPasted } from '../../events/BlocksCutPasted';
import { followsSibling } from '../../utils/follows-sibling';
import { isAskingBeforeDelete } from '../../utils/delete-confirm';
import { selectionRoots } from '../../utils/selection-roots';
import { isSelfPlacedParent } from '../blockManager/new-block-placement';
import { isPasteContinuation, PREPARE_PASTE_EVENT, recordPasteHandling, type PastePreparation } from '../../utils/paste-continuation';
import { log } from '../../utils/logger';
import { inOneUndoStep } from '../../utils/one-undo-step';
import { waitAtMost } from '../../utils/lazy-styles';
import { DropParentTint, nestedToggleHalo } from '../drag/utils/DropParentTint';
import { getListItemDepth } from '../drag/utils/depthUtils';
import { ancestorLevel } from '../drag/utils/nestLevel';

import { BLOK_MIME_TYPE, NEXT_SPACE_MIMES, NOTION_BLOCKS_V3_MIME } from './constants';
import { ToolRegistry } from './tool-registry';
import { blokClipboardText } from './blok-clipboard-text';
// Type only: the pipeline loads on the first paste.
import type { PasteEngine } from './engine';
import { importEngine } from './paste-code';
import { placeIn, selectPlace, type PastePlace } from './paste-place';
import { TextUnderPaste } from './text-under-paste';
import type { Block } from '../../block';
import type { CrossBlockTextSelection } from '../../selection/cross-block-range';
import type { TreePlacement } from '../../utils/tree-order';
import type { OutputBlockData } from '../../../../types/data-formats/output-data';

/** How far down a block a dragged file flips from above it to below it. */
const FILE_DROP_SPLIT = 0.65;

/** How long a first-load paste waits for the one before it. Matches the table's paste continuation. */
const FIRST_PASTE_WAIT_MS = 5000;

/** How one paste or drop runs. */
interface PasteRun {
  /** Paste without formatting, so no HTML hook runs. */
  plainOnly?: boolean;
  /** Its waiting is over and its undo step is open: it must not wait or start a step. */
  isPrepared?: boolean;
  /**
   * The person made it, so one that waited lands as an undo step of its own.
   * Not set for a paste that finishes another one: it stays in that one's step.
   */
  isGesture?: boolean;
  /** Only for markup the editor's own code hands in, never a clipboard. */
  trustPageIds?: boolean;
  /** A file drop at the line drawn above a block. */
  placement?: TreePlacement;
}

const snapshots = new WeakSet<DataTransfer>();

/**
 * A copy of a DataTransfer that stays readable after its event is over.
 * Reads every listed type plus the flavours the pipeline asks for by name,
 * since `types` does not always list them.
 * @param dataTransfer - the event's clipboard or drop data
 */
const snapshotOf = (dataTransfer: DataTransfer): DataTransfer => {
  // One paste keeps one copy: the pipeline knows by it what the paste was prepared with.
  if (snapshots.has(dataTransfer)) {
    return dataTransfer;
  }

  const types = Array.from(dataTransfer.types ?? []);
  const named = ['text/plain', 'text/html', BLOK_MIME_TYPE, NOTION_BLOCKS_V3_MIME, ...NEXT_SPACE_MIMES];
  const data = new Map([...new Set([...types, ...named])].filter(type => type !== 'Files').map(type => [type, dataTransfer.getData(type)]));
  const files = Array.from(dataTransfer.files ?? []);
  const items = Array.from(dataTransfer.items ?? []).map((item) => {
    const file = item.kind === 'file' ? item.getAsFile() : null;

    return { kind: item.kind, type: item.type, getAsFile: (): File | null => file };
  });
  // FilesHandler checks for setData to tell a DataTransfer from other data.
  const parts = { types, files, items, getData: (type: string): string => data.get(type) ?? '', setData: (): void => undefined };
  const snapshot = parts as unknown as DataTransfer;

  snapshots.add(snapshot);

  return snapshot;
};

/** A clipboard that holds only `text`, for paste without formatting. */
const plainTextOnly = (text: string): DataTransfer => snapshotOf({
  types: ['text/plain'],
  getData: (type: string): string => (type === 'text/plain' ? text : ''),
} as unknown as DataTransfer);

/**
 * @class Paste
 * @classdesc Contains methods to handle paste on blok
 * @module Paste
 * @version 2.0.0
 */
export class Paste extends Module {
  /** If string's length is greater than this number we don't check paste patterns */
  public static readonly PATTERN_PROCESSING_MAX_LENGTH = 450;

  /** Custom Blok mime-type to handle in-blok copy/paste actions */
  public readonly MIME_TYPE = BLOK_MIME_TYPE;

  private toolRegistry!: ToolRegistry;
  private engineLoad: Promise<PasteEngine> | null = null;
  private loadedEngine: PasteEngine | null = null;
  /** Pastes made before the pipeline loaded, run one at a time in order. Null when none wait. */
  private firstPastes: Promise<void> | null = null;
  /** The selected blocks the last waiting paste goes after, and those it left selected once it landed. */
  private blocksUnderPaste: { roots: Block[]; landed: Block[] | null; waiting: number } | null = null;
  /** The text the last waiting paste is to replace. */
  private textUnderPaste: TextUnderPaste | null = null;

  /** Continuations whose code did not load: their plain text goes in without another load. */
  private readonly unloaded = new WeakMap<DataTransfer, { error: unknown }>();

  /**
   * Whether the most recent keyboard activity had Shift held. A `paste`
   * ClipboardEvent carries no modifier flags, so we read Shift from the
   * keydown/keyup that drives Cmd/Ctrl+Shift+V and use it to route the paste
   * to the raw plain-text path (paste-without-formatting), bypassing the
   * markdown/HTML→blocks conversion pipeline.
   */
  private isShiftHeld = false;

  /**
   * Set onPaste callback and collect tools' paste configurations.
   */
  public async prepare(): Promise<void> {
    const { Tools } = this.Blok;

    this.toolRegistry = new ToolRegistry(Tools.blockTools, this.config);

    await this.toolRegistry.processTools();
  }

  /**
   * Closes the link paste menu if it is still open.
   */
  public destroy(): void {
    this.engineLoad?.then(engine => engine.destroy(), () => undefined);
  }

  /**
   * Loads the paste pipeline. A caller that changes the document before it
   * pastes awaits this first, so a failed load changes nothing.
   */
  public async load(): Promise<void> {
    await this.engine();
  }

  /** Loads the pipeline ahead of the first paste. A failure stays silent: the next paste loads it again. */
  public warm(): void {
    if (!this.isDestroyed && !this.Blok.ReadOnly.isEnabled) {
      this.engine().catch(() => undefined);
    }
  }

  /**
   * Process text data (public API).
   * Used by API.renderFromHTML() to process HTML or plain text.
   * @param data - Text or HTML string to process
   * @param isHTML - If true, process as HTML, otherwise as plain text
   */
  public async processText(data: string, isHTML = false): Promise<void> {
    await (await this.engine()).processText(data, isHTML);
  }

  /**
   * The blocks a paste of `html` gives, without touching this editor.
   * @param html - the HTML to paste
   */
  public async blocksFromHtml(html: string): Promise<OutputBlockData[]> {
    return (await this.engine()).blocksFromHtml(html);
  }

  /**
   * Set read-only state.
   */
  public toggleReadOnly(readOnlyEnabled: boolean): void {
    if (!readOnlyEnabled) {
      this.setCallback();
    } else {
      this.unsetCallback();
    }
  }

  /**
   * Handle pasted data transfer object. Reads it at once: the browser empties
   * a clipboard once its event is over, and the pipeline may still be loading.
   * @param how - how the paste runs
   */
  public async processDataTransfer(dataTransfer: DataTransfer, pasteTarget?: Element, how: PasteRun = {}): Promise<void> {
    const snapshot = snapshotOf(dataTransfer);

    await this.withEngine(snapshot, how, engine => engine.processDataTransfer(snapshot, pasteTarget, how.trustPageIds, how.placement));
  }

  /** The paste pipeline. One shared load; a failed one is dropped so the next paste tries again. */
  private engine(): Promise<PasteEngine> {
    if (this.engineLoad !== null) {
      return this.engineLoad;
    }

    const load = importEngine().then(({ PasteEngine: Engine }) => {
      const engine = new Engine(this.Blok, this.config, this.toolRegistry, (payload) => this.eventsDispatcher.emitNotification(BlocksCutPasted, payload));

      this.loadedEngine = engine;

      return engine;
    });

    this.engineLoad = load;
    load.catch(() => {
      if (this.engineLoad === load) {
        this.engineLoad = null;
      }
    });

    return load;
  }

  /**
   * Runs a paste or drop the editor already took from the browser. A paste
   * that has to wait, for its code or for the host, waits in line and lands
   * at the place it was made: the person may move the caret meanwhile. A
   * failed load still lands the plain text, since the event's default was
   * prevented.
   * @param clipboard - the event's data, already copied
   * @param how - how the paste runs
   * @param paste - the pipeline call
   */
  private async withEngine(clipboard: DataTransfer, how: PasteRun, paste: (engine: PasteEngine) => Promise<void>): Promise<void> {
    const failure = this.unloaded.get(clipboard);

    if (failure !== undefined) {
      this.pasteUnloaded(failure.error, this.placeOfPaste(), clipboard, how);

      return;
    }

    const isReady = how.isPrepared === true || this.isReadyFor(clipboard, how);

    if (isReady && this.firstPastes === null) {
      const engine = await this.engine();

      if (this.canStillPaste()) {
        await paste(engine);
      }

      return;
    }

    const place = this.placeOfPaste();

    // It does not wait behind the pastes in line, one of which may never settle.
    if (isReady) {
      return this.pasteAt(place, clipboard, { ...how, isPrepared: true }, this.engine(), paste);
    }

    const engine = this.loadCodeFor(clipboard, how);

    return this.inTurn(() => this.pasteAt(place, clipboard, how, engine, paste));
  }

  /** Runs a paste that waits after the ones made before it. */
  private inTurn(run: () => Promise<void>): Promise<void> {
    const turn = waitAtMost(this.firstPastes ?? Promise.resolve(), FIRST_PASTE_WAIT_MS).then(run);
    const done = turn.catch(() => undefined);

    this.firstPastes = done;
    void done.then(() => {
      if (this.firstPastes === done) {
        this.firstPastes = null;
      }
    });

    return turn;
  }

  private async pasteAt(
    place: PastePlace,
    clipboard: DataTransfer,
    how: PasteRun,
    load: Promise<PasteEngine>,
    paste: (engine: PasteEngine) => Promise<void>
  ): Promise<void> {
    const engine = await load.catch((error: unknown) => {
      this.pasteUnloaded(error, place, clipboard, how);


      return null;
    });

    if (engine === null || !this.canStillPaste()) {
      return;
    }
    if (!this.returnTo(place)) {
      return;
    }
    this.startOwnStep(how);
    // Same synchronous step as returnTo: the pipeline reads the current block before it awaits.
    await paste(engine);
  }

  /**
   * Does the waiting of a paste a tool will finish later, before the tool
   * opens its undo step.
   */
  private readonly prepareContinuation = (event: Event): void => {
    const { detail } = event as CustomEvent<PastePreparation>;

    // An editor nested in this one hears it first.
    if (detail.clipboard !== undefined) {
      return;
    }
    const clipboard = snapshotOf({
      types: Object.keys(detail.content),
      getData: (type: string): string => detail.content[type] ?? '',
    } as unknown as DataTransfer);

    detail.clipboard = clipboard;
    if (this.isReadyFor(clipboard, {})) {
      return;
    }
    detail.waiting = this.loadCodeFor(clipboard, {}).then(() => undefined, (error: unknown) => {
      if (this.loadedEngine === null) {
        this.unloaded.set(clipboard, { error });
      }
    });
  };

  private pasteUnloaded(error: unknown, place: PastePlace, clipboard: DataTransfer, how: PasteRun): void {
    this.throwHostError(error);
    if (this.canStillPaste()) {
      log('Paste: the paste code failed to load, so the clipboard text was pasted without formatting.', 'warn', error);
      this.startOwnStep(how);
      this.pasteAsPlainText(place, clipboard, how);
    }
  }

  /** With the code in, only the host's own callback can fail the waiting: no reason to paste around it. */
  private throwHostError(error: unknown): void {
    if (this.loadedEngine !== null) {
      throw error;
    }
  }

  /**
   * Does all the waiting of a paste: loads its code and asks the host. Nothing
   * in the document may change before it is over: a wait in the middle of a
   * paste would show a half-done page and hold the undo step open for what
   * the person types.
   */
  private loadCodeFor(clipboard: DataTransfer, { plainOnly, trustPageIds }: PasteRun): Promise<PasteEngine> {
    const load = this.engine().then(async (engine) => {
      // A paste dropped by now runs no callback of the host and asks it nothing.
      if (plainOnly !== true && this.canStillPaste()) {
        await engine.prepareFor(clipboard, trustPageIds);
      }

      return engine;
    });

    // It starts before its turn, so a failure may come before anyone awaits it.
    load.catch(() => undefined);

    return load;
  }

  /** Whether a paste of `clipboard` has nothing to wait for. */
  private isReadyFor(clipboard: DataTransfer, { plainOnly, trustPageIds }: PasteRun): boolean {
    return this.loadedEngine !== null && (plainOnly === true || this.loadedEngine.isReadyFor(clipboard, trustPageIds));
  }

  /** The person may have typed since the paste: what lands now is a step of its own. */
  private startOwnStep({ isPrepared, isGesture }: PasteRun): void {
    if (isPrepared === true || isGesture !== true) {
      return;
    }
    this.Blok.BlockManager.landHeldUserEdits();
    this.Blok.YjsManager.beginGesture('discrete');
  }

  /**
   * Replaces text selected across blocks once the paste can land. The text
   * stays until then: a delete made first would be saved and sent to the room
   * without the paste, and a failed load would leave it deleted.
   * @param event - the paste, already taken from the browser
   * @param clipboard - what the clipboard held at the event
   * @param selection - the text to replace
   */
  private pasteOverTextOnceReady(event: ClipboardEvent, clipboard: DataTransfer, selection: CrossBlockTextSelection): Promise<void> {
    const how: PasteRun = { plainOnly: this.isShiftHeld, isGesture: !isPasteContinuation(event) };
    const load = this.loadCodeFor(clipboard, how);
    const text = this.textUnderPaste?.isUnder(selection.range) === true ? this.textUnderPaste : new TextUnderPaste(this.Blok, selection);

    this.textUnderPaste = text;
    text.waiting++;

    return this.inTurn(async () => {
      try {
        await this.pasteOverText(event, clipboard, how, load, text);
        text.landed = this.placeOfPaste();
      } finally {
        text.waiting--;
        text.release();
        if (text.waiting === 0 && this.textUnderPaste === text) {
          this.textUnderPaste = null;
        }
      }
    });
  }

  private async pasteOverText(event: ClipboardEvent, clipboard: DataTransfer, how: PasteRun, load: Promise<PasteEngine>, text: TextUnderPaste): Promise<void> {
    const engine = await load.catch((error: unknown) => {
      this.pasteUnloaded(error, text.landed ?? text.place, clipboard, how);

      return null;
    });

    if (engine === null || !this.canStillPaste()) {
      return;
    }
    const { BlockManager } = this.Blok;
    // A block drag holds the blocks it moves, so none may go now.
    const replaces = text.landed === null && !this.Blok.DragManager?.isDragging && text.select();

    if (!replaces && !this.returnTo(text.landed ?? text.place)) {
      return;
    }
    this.startOwnStep(how);
    await inOneUndoStep(BlockManager, () => this.pasteAtCaret(event, clipboard, {
      ...how,
      isPrepared: true,
      target: replaces ? event.target : BlockManager.currentBlock?.currentInput ?? null,
    }));
  }

  private pasteAsPlainText(place: PastePlace, clipboard: DataTransfer, { plainOnly }: PasteRun): void {
    const html = clipboard.getData('text/html');

    // The host hook sees every HTML paste, as it does when the pipeline runs.
    if (plainOnly !== true && html !== '' && this.config.onBeforePaste) {
      this.config.onBeforePaste(html);
    }
    if (this.returnTo(place) && this.caretInEditor()) {
      this.insertPlainText(clipboard.getData('text/plain'));
    }
  }

  /** Destroy or read-only can land while the pipeline loads. */
  private canStillPaste(): boolean {
    return !this.isDestroyed && !this.Blok.ReadOnly.isEnabled;
  }

  private placeOfPaste(): PastePlace {
    const block = this.Blok.BlockManager.currentBlock;
    const selection = window.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

    return placeIn(block, range);
  }

  private caretInEditor(): boolean {
    const anchor = window.getSelection()?.anchorNode ?? null;

    return anchor !== null && this.Blok.UI.nodes.holder.contains(anchor);
  }

  /**
   * Puts the caret back where the paste was made. When that block is gone,
   * the paste goes to the caret if it is still in the editor.
   * @param place - read in the paste event
   * @returns false when there is nowhere in the editor to paste
   */
  private returnTo(place: PastePlace): boolean {
    const { BlockManager } = this.Blok;

    if (place.blockId === undefined) {
      return true;
    }

    const block = BlockManager.getBlockById(place.blockId);

    if (block === undefined) {
      const anchor = window.getSelection()?.anchorNode;

      if (!this.caretInEditor() || !(anchor instanceof Node)) {
        log('Paste: the place of the paste left the editor while the paste code loaded, so nothing was pasted.', 'warn');

        return false;
      }
      BlockManager.setCurrentBlockByChildNode(anchor);

      return true;
    }

    BlockManager.currentBlock = block;

    const input = selectPlace(block, place);

    if (input !== undefined) {
      block.currentInput = input;
    }

    return true;
  }

  private insertPlainText(text: string): void {
    if (text === '') {
      return;
    }

    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

    this.Blok.Caret.insertContentAtCaretPosition(escaped);
  }

  private async processAsText(plainData: string, how: PasteRun): Promise<void> {
    await this.withEngine(plainTextOnly(plainData), { ...how, plainOnly: true }, engine => engine.processAsText(plainData));
  }

  /**
   * Set onPaste callback handler.
   */
  private setCallback(): void {
    const holder = this.Blok.UI.nodes.holder;

    this.listeners.on(holder, 'paste', this.handlePasteEventWrapper);
    this.listeners.on(holder, PREPARE_PASTE_EVENT, this.prepareContinuation);
    this.listeners.on(document, 'paste', this.handleDocumentPasteEvent);
    this.listeners.on(holder, 'keydown', this.handleShiftStateWrapper);
    this.listeners.on(holder, 'keyup', this.handleShiftStateWrapper);
    this.listeners.on(holder, 'drop', this.handleDropEventWrapper);
    this.listeners.on(holder, 'dragover', this.handleDragOverEventWrapper);
    this.listeners.on(holder, 'dragleave', this.handleDragLeaveEventWrapper);
    this.listeners.on(holder, 'dragstart', this.noteOwnDragStart);
    this.listeners.on(holder, 'dragend', this.noteOwnDragEnd);
  }

  /**
   * Unset onPaste callback handler.
   */
  private unsetCallback(): void {
    const holder = this.Blok.UI.nodes.holder;

    this.listeners.off(holder, 'paste', this.handlePasteEventWrapper);
    this.listeners.off(holder, PREPARE_PASTE_EVENT, this.prepareContinuation);
    this.listeners.off(document, 'paste', this.handleDocumentPasteEvent);
    this.listeners.off(holder, 'keydown', this.handleShiftStateWrapper);
    this.listeners.off(holder, 'keyup', this.handleShiftStateWrapper);
    this.listeners.off(holder, 'drop', this.handleDropEventWrapper);
    this.listeners.off(holder, 'dragover', this.handleDragOverEventWrapper);
    this.listeners.off(holder, 'dragleave', this.handleDragLeaveEventWrapper);
    this.listeners.off(holder, 'dragstart', this.noteOwnDragStart);
    this.listeners.off(holder, 'dragend', this.noteOwnDragEnd);
    this.ownDrag = false;
    this.clearDropIndicator();
    this.parentTint.clear();
  }

  /**
   * Wrapper handler for paste event that matches listeners.on signature.
   */
  private handlePasteEventWrapper = (event: Event): void => {
    recordPasteHandling(event, this.handlePasteEvent(event as ClipboardEvent));
  };

  /**
   * Track whether Shift is currently held so a following paste can route to
   * the raw plain-text path. Reading shiftKey on both keydown and keyup keeps
   * the flag in sync as the modifier is pressed and released.
   */
  private handleShiftStateWrapper = (event: Event): void => {
    this.isShiftHeld = (event as KeyboardEvent).shiftKey;
  };

  private handleDropEventWrapper = (event: Event): void => {
    void this.handleDropEvent(event as DragEvent);
  };

  private handleDragOverEventWrapper = (event: Event): void => {
    this.handleDragOverEvent(event as DragEvent);
  };

  private handleDragLeaveEventWrapper = (event: Event): void => {
    this.handleDragLeaveEvent(event as DragEvent);
  };

  private dataTransferHasFiles(dataTransfer: DataTransfer | null | undefined): boolean {
    if (!dataTransfer) {
      return false;
    }

    const types = Array.from(dataTransfer.types ?? []);

    if (types.includes('Files')) {
      return true;
    }

    return Boolean(dataTransfer.files?.length);
  }

  /** A native drag started inside the editor (a text move): the browser keeps it. */
  private ownDrag = false;

  private noteOwnDragStart = (): void => {
    this.ownDrag = true;
  };

  private noteOwnDragEnd = (): void => {
    this.ownDrag = false;
  };

  /**
   * Text, HTML or a link dragged in from outside. Notion shows its block drop
   * line for it and inserts nothing; a native field keeps its own text drop.
   */
  private isOutsideTextDrag(event: DragEvent): boolean {
    const types = Array.from(event.dataTransfer?.types ?? []);

    return !this.ownDrag
      && !this.dataTransferHasFiles(event.dataTransfer)
      && ['text/plain', 'text/html', 'text/uri-list'].some(type => types.includes(type))
      && !(event.target instanceof Element && event.target.closest('input, textarea, select') !== null);
  }

  private dropIndicatorHolder: HTMLElement | null = null;
  private dropPlate: HTMLElement | null = null;
  private readonly parentTint = new DropParentTint();
  /** Where a drop lands while the shown line is a list row's (DragController.outsideDropSlot). */
  private rowPlacement: TreePlacement | null = null;

  private handleDragOverEvent = (event: DragEvent): void => {
    const { dataTransfer } = event;

    if (this.isOutsideTextDrag(event)) {
      // A part that took the drag keeps its own cue.
      if (event.defaultPrevented) {
        this.clearDropIndicator();
        this.parentTint.show(null);

        return;
      }
      event.preventDefault();
      this.updateDropIndicator(event);

      return;
    }

    if (!this.dataTransferHasFiles(dataTransfer)) {
      return;
    }

    event.preventDefault();

    if (dataTransfer) {
      dataTransfer.dropEffect = 'copy';
    }

    this.updateDropIndicator(event);
  };

  private updateDropIndicator(event: DragEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    const blockHolder = target?.closest('[data-blok-element]');

    // A placeholder that draws its own plate is the only cue, as in Notion.
    if (!(blockHolder instanceof HTMLElement) || target?.closest('[data-blok-drop-cue="plate"]')) {
      this.clearDropIndicator();
      this.parentTint.show(null);

      return;
    }

    const plate = this.replacePlate(event, blockHolder);

    if (plate !== null) {
      this.parentTint.show(null);
      if (plate !== this.dropPlate) {
        this.clearDropIndicator();
        plate.setAttribute('data-blok-drop-plate', '');
        this.dropPlate = plate;
      }

      return;
    }

    if (target !== null) {
      const tool = this.draggedFileTool(event, '') ?? this.Blok.Tools.defaultTool.name;

      this.rowPlacement = this.Blok.DragManager?.outsideDropSlot(target, event.clientX, event.clientY, tool, this.clearOwnMarks) ?? null;
    }

    if (this.rowPlacement !== null) {
      return;
    }

    const rect = blockHolder.getBoundingClientRect();
    // Notion's file-drop split: 26px down a 40px line, and below at 75% of its
    // 65px audio card. Not the block drag's 25px edge band.
    const split = rect.top + rect.height * FILE_DROP_SPLIT;
    const edge = event.clientY < split ? 'top' : 'bottom';

    if (this.dropPlate !== null || (this.dropIndicatorHolder && this.dropIndicatorHolder !== blockHolder)) {
      this.clearDropIndicator();
    }

    if (this.dropIndicatorHolder !== blockHolder) {
      this.fitLineToBlock(blockHolder, rect);
    }

    blockHolder.setAttribute('data-drop-indicator', edge);
    this.applySeamShift(blockHolder, edge);
    this.dropIndicatorHolder = blockHolder;
    this.tintLandingParent(blockHolder);
  }

  /**
   * Notion's halo on the container a file lands in, as for a block drag. A
   * file at either line lands in the block's own parent. Not on layout pieces
   * (columns, tabs) or a table, and not on a list item: its children are flat
   * holders, and the halo over them is the block drag's own geometry.
   */
  private tintLandingParent(blockHolder: HTMLElement): void {
    const { BlockManager } = this.Blok;
    const block = BlockManager.blocks.find(candidate => candidate.holder === blockHolder);
    const parent = block?.parentId == null ? undefined : BlockManager.getBlockById(block.parentId);
    const tinted = parent === undefined || parent.tool.isLayout || parent.name === 'list' || parent.name === 'table' || !parent.holder.contains(blockHolder)
      ? null
      : parent;

    // The halo box reads layout: only when the container changes, not on every dragover.
    if ((tinted?.holder ?? null) === this.parentTint.target) {
      return;
    }

    const lookup = (id: string): Block | undefined => BlockManager.getBlockById(id);

    this.parentTint.show(
      tinted?.holder ?? null,
      tinted === null ? 0 : ancestorLevel(tinted, lookup),
      0,
      0,
      tinted === null ? undefined : nestedToggleHalo(tinted, lookup)
    );
  }

  /**
   * The picture a dragged file would replace, or null. Notion plates a filled
   * picture and replaces it from any height. The drop replaces a block whose
   * tool the first file goes to (FilesHandler), so the cue follows that rule.
   * Only the MIME type is readable during a drag, not the file name.
   */
  private replacePlate(event: DragEvent, blockHolder: HTMLElement): HTMLElement | null {
    const picture = findOwn(blockHolder, '[data-blok-plate-hug]');
    const block = this.Blok.BlockManager.blocks.find(candidate => candidate.holder === blockHolder);

    if (!(picture instanceof HTMLElement) || block === undefined) {
      return null;
    }

    return this.draggedFileTool(event, block.name) === block.name ? picture : null;
  }

  /** The tool the first dragged file goes to, or undefined for no file. Only its MIME type is readable. */
  private draggedFileTool(event: DragEvent, over: string): string | undefined {
    const item = Array.from(event.dataTransfer?.items ?? []).find(candidate => candidate.kind === 'file');

    return item === undefined ? undefined : this.toolRegistry.findToolForFile(new File([], '', { type: item.type }), over);
  }

  /**
   * Below a sibling, the top slot is the line under the block above, on the
   * seam (DragController.applyLineShift does the same for a block drag).
   */
  private applySeamShift(blockHolder: HTMLElement, edge: 'top' | 'bottom'): void {
    const { BlockManager } = this.Blok;
    const block = BlockManager.blocks.find(candidate => candidate.holder === blockHolder);

    if (edge !== 'top' || block === undefined || !followsSibling(BlockManager.blocks, block)) {
      blockHolder.style.removeProperty('--drop-line-shift');

      return;
    }

    const thickness = parseFloat(getComputedStyle(blockHolder).getPropertyValue('--blok-dnd-drop-indicator-thickness')) || 0;

    blockHolder.style.setProperty('--drop-line-shift', `${thickness}px`);
  }

  /**
   * Where a drop at the line drawn above a block goes: before that block, in
   * its parent. Below an empty placeholder that draws the line (audio), after
   * it: as in Notion the file becomes a new block and the placeholder stays
   * empty. Below a filled block the file goes after it, never replacing it.
   */
  private linePlacement(): TreePlacement | undefined {
    const holder = this.dropIndicatorHolder;
    const edge = holder?.getAttribute('data-drop-indicator');

    if (holder === null || (edge !== 'top' && edge !== 'bottom')) {
      return undefined;
    }

    const { BlockManager } = this.Blok;
    const blocks = BlockManager.blocks;
    const block = blocks.find(candidate => candidate.holder === holder);

    // Below an empty block with no line card the file may still fill or replace it.
    if (block === undefined || (edge === 'bottom' && block.isEmpty && findOwn(holder, '[data-blok-drop-cue="line"]') === null)) {
      return undefined;
    }

    if (edge !== 'top') {
      return { parentId: block.parentId, afterId: block.id };
    }

    const sibling = blocks.slice(0, blocks.indexOf(block)).reverse().find(previous => previous.parentId === block.parentId);

    return { parentId: block.parentId, afterId: followsSibling(blocks, block) && sibling !== undefined ? sibling.id : null };
  }

  /**
   * Spans the shared drop-line CSS over the block's own box, as DragController
   * does for a block drag. A holder in a container already sits at its place
   * there, so only a list row's own depth indents the line.
   */
  private fitLineToBlock(blockHolder: HTMLElement, rect: DOMRect): void {
    const content = findOwn(blockHolder, '[data-blok-element-content]');
    const block = this.Blok.BlockManager.blocks.find(candidate => candidate.holder === blockHolder);

    if (content instanceof HTMLElement) {
      const contentRect = content.getBoundingClientRect();

      blockHolder.style.setProperty('--drop-indicator-side-left', `${contentRect.left - rect.left}px`);
      blockHolder.style.setProperty('--drop-indicator-side-right', `${rect.right - contentRect.right}px`);
    }

    blockHolder.style.setProperty('--drop-indicator-depth', String(getListItemDepth({ holder: blockHolder }) ?? 0));

    if (content instanceof HTMLElement && block !== undefined) {
      this.Blok.DragManager?.fitOutsideLineEnds(block);
    }
  }

  private readonly clearOwnMarks = (): void => {
    this.clearOwnLine();
    this.parentTint.show(null);
  };

  private clearDropIndicator(): void {
    this.rowPlacement = null;
    this.Blok.DragManager?.clearOutsideDrop();
    this.clearOwnLine();
  }

  private clearOwnLine(): void {
    this.dropPlate?.removeAttribute('data-blok-drop-plate');
    this.dropPlate = null;

    if (this.dropIndicatorHolder) {
      this.dropIndicatorHolder.removeAttribute('data-drop-indicator');
      this.dropIndicatorHolder.style.removeProperty('--drop-indicator-depth');
      this.dropIndicatorHolder.style.removeProperty('--drop-indicator-side-left');
      this.dropIndicatorHolder.style.removeProperty('--drop-indicator-side-right');
      this.dropIndicatorHolder.style.removeProperty('--drop-line-shift');
      this.dropIndicatorHolder = null;
    }
  }

  private handleDragLeaveEvent = (event: DragEvent): void => {
    const holder = this.Blok.UI.nodes.holder;
    const related = event.relatedTarget as Node | null;

    if (related && holder.contains(related)) {
      return;
    }

    this.clearDropIndicator();
    this.parentTint.clear();
  };

  private handleDropEvent = async (event: DragEvent): Promise<void> => {
    const placement = this.rowPlacement ?? this.linePlacement();

    this.clearDropIndicator();
    this.parentTint.clear();

    if (this.Blok.DragManager?.isDragging) {
      return;
    }

    if (this.isOutsideTextDrag(event)) {
      event.preventDefault();

      return;
    }

    if (!this.dataTransferHasFiles(event.dataTransfer)) {
      return;
    }

    event.preventDefault();

    const { BlockManager, Toolbar } = this.Blok;
    const currentBlock = BlockManager.setCurrentBlockByChildNode(event.target as HTMLElement);

    if (!currentBlock) {
      return;
    }

    if (this.toolRegistry.isException(currentBlock.name)) {
      return;
    }

    if (event.dataTransfer) {
      const dropTarget = event.target instanceof Element ? event.target : undefined;
      const before = new Set(BlockManager.blocks.map(block => block.id));

      await this.processDataTransfer(event.dataTransfer, dropTarget, { placement, isGesture: true });
      this.selectDropped(BlockManager.blocks.filter(block => !before.has(block.id)));
    }

    // Notion shows no + and ⋮⋮ after a file drop until the pointer moves.
    Toolbar.hideUntilPointerMoves();
  };

  /**
   * As in Notion, what a file drop puts in the page is selected, like the
   * blocks a block drag moves.
   */
  private selectDropped(blocks: Block[]): void {
    if (blocks.length === 0) {
      return;
    }

    const { BlockSelection } = this.Blok;

    BlockSelection.clearSelection();
    blocks.forEach(block => BlockSelection.selectBlock(block));
  }

  /**
   * Check if browser behavior suits better.
   */
  private isNativeBehaviour(element: EventTarget): boolean {
    // The target can be a highlight span inside a plain-text host (code), so read the host.
    const host = element instanceof Element ? element.closest('[contenteditable]') : null;

    return dom$.isNativeInput(element) || host?.getAttribute('contenteditable') === 'plaintext-only';
  }

  /**
   * Check if Blok should process pasted data and pass data transfer object to handler.
   */
  private handlePasteEvent = async (event: ClipboardEvent): Promise<void> => {
    /**
     * If the event was already handled (e.g., by the table grid paste listener),
     * skip processing to prevent duplicate content insertion.
     */
    if (event.defaultPrevented) {
      return;
    }

    /**
     * Layer 20: paste-during-drag bail (regression: wrong-block-dropped family).
     *
     * DragController captures live Block references when the drag starts and
     * commits them in `handleDrop` on mouseup. A paste firing mid-drag would
     * call `BlockManager.paste` / `insert` / `convertToTool`, any of which
     * reshuffles the flat blocks array under DragController's feet — the
     * resulting indices are stale and a later move() silently drops an
     * unrelated block. Mirrors the Cmd+Z-during-drag guard in
     * uiControllers/controllers/keyboard.ts handleZ.
     *
     * Swallow the paste so the drag completes cleanly; the user can paste
     * after releasing the mouse.
     */
    if (this.Blok.DragManager?.isDragging) {
      event.preventDefault();

      return;
    }

    // A delete question is open: the selection it keeps is not a paste target.
    if (isAskingBeforeDelete(this.Blok)) {
      return;
    }

    // Read now: the awaits below can outlive the event, and the browser empties its clipboard then.
    const clipboard = event.clipboardData ? snapshotOf(event.clipboardData) : null;
    const { BlockManager, BlockSelection, CrossBlockSelection } = this.Blok;
    const { textSelection } = CrossBlockSelection;

    // Before the first await: a native paste into the focused block must not run as well.
    if (textSelection === null && BlockSelection.anyBlockSelected) {
      event.preventDefault();
      await this.pasteOverBlocks(clipboard, !isPasteContinuation(event));

      return;
    }

    const how = { plainOnly: this.isShiftHeld, isGesture: !isPasteContinuation(event), target: event.target };

    if (textSelection === null) {
      await this.pasteAtCaret(event, clipboard, how);

      return;
    }

    event.preventDefault();
    if (clipboard !== null && !this.isReadyFor(clipboard, how)) {
      await this.pasteOverTextOnceReady(event, clipboard, textSelection);

      return;
    }

    // The delete of the selection and the paste are one action.
    await inOneUndoStep(BlockManager, () => this.pasteAtCaret(event, clipboard, { ...how, isPrepared: true }));
  };

  /**
   * Paste at the caret, first deleting a text selection that spans blocks.
   * @param event - the paste
   * @param clipboard - what the clipboard held at the event
   * @param how - how the paste runs, and the element it goes to
   */
  private async pasteAtCaret(
    event: ClipboardEvent,
    clipboard: DataTransfer | null,
    { target: madeIn, ...how }: PasteRun & { target: EventTarget | null }
  ): Promise<void> {
    const { BlockManager, BlockEvents, CrossBlockSelection, Toolbar } = this.Blok;

    /**
     * A paste over a cross-block text selection replaces it. The range spans two
     * editing hosts, so nothing deletes it on its own — left in place, the
     * pasted content would be inserted BESIDE the still-selected text.
     *
     * Afterwards `event.target` may be detached (the merge can rebuild the host
     * it pointed at), so the destination is re-read from the caret the deletion
     * left behind rather than from the event.
     *
     * Every other paste reaches its preventDefault without an await: Firefox
     * pastes by itself as soon as the listeners return.
     */
    const replacedTextSelection = CrossBlockSelection.textSelection !== null;
    // Also a paste that waited for its code and then found its text changed.
    const isTaken = replacedTextSelection || event.defaultPrevented;

    if (replacedTextSelection) {
      event.preventDefault();
      await BlockEvents.clearCrossBlockTextSelectionForPaste();
    }

    const currentBlock = (replacedTextSelection ? BlockManager.currentBlock : undefined) ??
      BlockManager.setCurrentBlockByChildNode(madeIn as HTMLElement);

    if (!currentBlock) {
      return;
    }

    const target = replacedTextSelection ? currentBlock.currentInput : madeIn;
    const isNative = Boolean(target && this.isNativeBehaviour(target) && clipboard && !clipboard.types.includes('Files'));
    const isException = this.toolRegistry.isException(currentBlock.name);

    // The browser's paste is cancelled already, so the text must land here.
    if (isTaken && clipboard && (isNative || isException)) {
      this.typeAtCaret(blokClipboardText(clipboard.getData(BLOK_MIME_TYPE)) ?? clipboard.getData('text/plain'));

      return;
    }

    if (isNative && clipboard) {
      this.pasteBlokTextIntoPlainHost(event, clipboard);

      return;
    }

    if (isException) {
      return;
    }

    event.preventDefault();

    if (clipboard) {
      const eventTarget = target instanceof Element ? target : undefined;
      const pasteTarget = replacedTextSelection ? currentBlock.currentInput : eventTarget;

      // Cmd/Ctrl+Shift+V (paste without formatting): insert the clipboard's
      // raw text/plain payload, skipping the markdown/HTML→blocks conversion
      // that processDataTransfer would otherwise apply.
      if (how.plainOnly === true) {
        await this.processAsText(clipboard.getData('text/plain'), how);
      } else {
        await this.processDataTransfer(clipboard, pasteTarget, how);
      }
    }

    Toolbar.moveAndOpen();
  }

  /**
   * A plain-text host (code) takes the browser's own paste, but Blok's text/plain
   * is Markdown, so a Blok block copy would land as a fenced block. Insert its
   * blocks' text instead. Native inputs keep the browser paste.
   */
  private pasteBlokTextIntoPlainHost(event: ClipboardEvent, clipboard: DataTransfer): void {
    const blok = clipboard.getData(BLOK_MIME_TYPE);
    const text = blok === '' || dom$.isNativeInput(event.target) ? null : blokClipboardText(blok);

    if (text === null || text === '' || !window.getSelection()?.rangeCount) {
      return;
    }
    event.preventDefault();
    this.typeAtCaret(text);
  }

  /** @param text - goes in at the caret, as if typed */
  private typeAtCaret(text: string): void {
    const range = window.getSelection()?.rangeCount ? window.getSelection()?.getRangeAt(0) : undefined;

    if (text === '' || range === undefined) {
      return;
    }

    // insertText fires the input events the host refreshes on, and joins native undo. jsdom has no execCommand.
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- no other API inserts text as a user edit
    if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) {
      return;
    }
    const node = document.createTextNode(text);

    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }

  /** The top blocks of the block selection. */
  private selectedRoots(): Block[] {
    return selectionRoots(this.Blok.BlockManager.blocks.filter(block => block.selected));
  }

  /**
   * Pastes after the selected blocks. The waiting comes first: the undo step
   * is held from the landing line to the content, and what the person types
   * meanwhile must not join it.
   * @param clipboard - what the clipboard held at the event
   * @param isGesture - false when it finishes another paste
   */
  private async pasteOverBlocks(clipboard: DataTransfer | null, isGesture: boolean): Promise<void> {
    const { BlockManager } = this.Blok;
    const how: PasteRun = { plainOnly: this.isShiftHeld, isGesture };
    const roots = this.selectedRoots();

    if (clipboard === null) {
      return;
    }
    if (this.isReadyFor(clipboard, how)) {
      await inOneUndoStep(BlockManager, () => this.pasteOverBlockSelection(clipboard, { ...how, isPrepared: true }, roots));

      return;
    }
    const load = this.loadCodeFor(clipboard, how);
    const before = this.blocksUnderPaste;
    const under = before !== null && before.roots.length === roots.length && before.roots.every((root, index) => root === roots[index])
      ? before
      : { roots, landed: null, waiting: 0 };

    this.blocksUnderPaste = under;
    under.waiting++;
    await this.inTurn(async () => {
      try {
        const failure = await load.then(() => null, (error: unknown) => ({ error }));

        if (failure !== null) {
          this.throwHostError(failure.error);
        }
        if (this.canStillPaste()) {
          this.startOwnStep(how);
          await inOneUndoStep(BlockManager, () => this.pasteOverBlockSelection(clipboard, { ...how, isPrepared: true }, under.landed ?? under.roots, failure));
          under.landed = this.selectedRoots();
        }
      } finally {
        under.waiting--;
        if (under.waiting === 0 && this.blocksUnderPaste === under) {
          this.blocksUnderPaste = null;
        }
      }
    });
  }

  /**
   * A paste over selected blocks never replaces them (RULES E36, as in Notion):
   * it lands right after the last selected block, at its level, and the pasted
   * blocks, children included, become the selection.
   * @param clipboard - what the clipboard held at the event
   * @param how - how the paste runs
   * @param roots - the selected blocks
   * @param failure - why the paste code did not load: the plain text goes in
   */
  private async pasteOverBlockSelection(clipboard: DataTransfer, how: PasteRun, roots: Block[], failure: { error: unknown } | null = null): Promise<void> {
    const { BlockManager, BlockSelection, Caret } = this.Blok;
    // A peer or an undo can take blocks away while the paste waits.
    const last = roots.filter(({ id }) => BlockManager.getBlockById(id) !== undefined).at(-1);

    if (last === undefined) {
      return;
    }
    // Notion ignores an empty paste here (notion-motion.md Round 68 §2). A "Files" type reads '' while files are there.
    if (clipboard.files.length === 0 && Array.from(clipboard.types).every(type => clipboard.getData(type) === '')) {
      return;
    }

    const before = new Set(BlockManager.blocks.map(block => block.id));
    // The paste replaces this empty block, so the landing joins the paste's undo step.
    const target = this.insertAfterSubtree(last);

    BlockSelection.clearSelection();
    Caret.setToBlock(target, Caret.positions.START);

    if (failure !== null) {
      this.pasteUnloaded(failure.error, this.placeOfPaste(), clipboard, how);
    } else if (how.plainOnly === true) {
      await this.processAsText(clipboard.getData('text/plain'), how);
    } else {
      await this.processDataTransfer(clipboard, target.currentInput, how);
    }

    BlockManager.blocks
      .filter(block => !before.has(block.id))
      .forEach(block => BlockSelection.selectBlock(block));

    // No caret on a block selection: focus parks on body, as after Escape.
    window.getSelection()?.removeAllRanges();
    if (document.activeElement instanceof HTMLElement && this.Blok.UI.nodes.holder.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  /**
   * An empty block right after `block` and its children, at its level.
   * A table or database places its children itself, so under one the insert
   * keeps the flat index and names the parent. The index alone names none in a
   * database row, and past the last cell it means "after the table".
   * @param block - the block to land after
   */
  private insertAfterSubtree(block: Block): Block {
    const { BlockManager } = this.Blok;
    const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);

    if (parent === undefined || !isSelfPlacedParent(parent, id => BlockManager.getBlockById(id))) {
      return BlockManager.insert({ placement: { parentId: block.parentId, afterId: block.id } });
    }
    const isUnder = (candidate: Block | undefined): boolean => {
      const walk = (id: string | null): boolean => id !== null && (id === block.id || walk(BlockManager.getBlockById(id)?.parentId ?? null));

      return candidate !== undefined && walk(candidate.parentId);
    };
    const start = BlockManager.getBlockIndex(block) + 1;
    const end = BlockManager.blocks.slice(start).findIndex(candidate => !isUnder(candidate));

    return BlockManager.insertInsideParent(parent.id, end === -1 ? BlockManager.blocks.length : start + end);
  }

  /**
   * The browser fires a paste at the focused element. After a rubber-band or
   * keyboard block selection that is body, outside the holder listener.
   */
  private handleDocumentPasteEvent = (event: Event): void => {
    const target = event.target;
    const holder = this.Blok.UI.nodes.holder;

    if (
      event.defaultPrevented ||
      (target instanceof Node && holder.contains(target)) ||
      (target instanceof HTMLElement && (dom$.isNativeInput(target) || target.isContentEditable)) ||
      !this.Blok.BlockSelection.anyBlockSelected
    ) {
      return;
    }

    this.handlePasteEventWrapper(event);
  };
}
