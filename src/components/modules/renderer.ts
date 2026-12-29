import type { BlockToolData, OutputBlockData } from '../../../types';
import { Module } from '../__module';
import type { Block } from '../block';
import type { BlockToolAdapter } from '../tools/block';
import { generateBlockId, log, logLabeled } from '../utils';
import { LastRunMemo } from '../utils/last-run-memo';
import { createTextCleaner, sanitizeBlocks, stripUnsafeUrlsDeep, type TextCleaner } from '../utils/sanitizer';
import {
  analyzeDataFormat,
  expandToHierarchical,
  normalizeTableChildParents,
  reclaimDetachedTableCells,
  shouldExpandToHierarchical,
  type DataFormatAnalysis,
} from '../utils/data-model-transform';
import { migrateMarkColors } from '../utils/color-migration';
import { migrateBlocks } from '../migration/block-migrations';
import { richTextInputToHtml } from '../utils/rich-text-input';
import { applyLinkConfig } from '../utils/apply-link-config';
import { holdEarlyMedia } from '../utils/near-viewport';
import { setupSlicesOf } from '../utils/slices';
import { DATA_ATTR } from '../constants';
import { composeOldShapeData, holdsWordsOfOthers } from '../utils/old-shape';
import { composeStubData, resolveBlockTool } from '../utils/stub-tool';
import { BlocksRendered } from '../events';
import { SELF_PLACING_PARENTS } from '../../tools/nested-blocks';
import { appendAll } from '../../shared/large-arrays';

/**
 * Reorders stored blocks into a depth-first walk of their tree: roots in input
 * order, each followed by its children — first those its `content` lists, in
 * that order, then the rest in input order. Keyboard navigation, flat-index
 * DOM anchoring and the save gate all assume this order; stored data from a
 * host may not follow it.
 *
 * A child missing from its parent's `content` is appended to a copy of that
 * list, so the document the editor builds from these blocks (which orders
 * children by `content`) agrees with the flat order. Tables and databases are
 * left alone: they keep children outside `content`. A parent that is not in
 * the input counts as root, as in the saver. Duplicate ids leave the input
 * untouched: the renderer renames them later, so an id would be ambiguous here.
 * @param blocks - stored blocks, already expanded to the flat model
 */
export const toDepthFirstOrder = (blocks: OutputBlockData[]): OutputBlockData[] => {
  const ids = blocks.flatMap(block => typeof block.id === 'string' ? [block.id] : []);
  const idSet = new Set(ids);

  if (idSet.size !== ids.length) {
    return blocks;
  }

  const parentIdOf = (block: OutputBlockData): string | null =>
    typeof block.parent === 'string' && block.parent !== block.id && idSet.has(block.parent) ? block.parent : null;
  const childrenOf = new Map<string, OutputBlockData[]>();

  for (const block of blocks) {
    const parentId = parentIdOf(block);

    if (parentId === null) {
      continue;
    }

    const siblings = childrenOf.get(parentId);

    if (siblings === undefined) {
      childrenOf.set(parentId, [ block ]);
    } else {
      siblings.push(block);
    }
  }

  const unlisted = new Map<OutputBlockData, string[]>();
  const ordered: OutputBlockData[] = [];
  const visited = new Set<OutputBlockData>();

  const visit = (root: OutputBlockData): void => {
    const stack = [root];

    while (stack.length > 0) {
      const block = stack.pop();

      if (block === undefined || visited.has(block)) {
        continue;
      }
      visited.add(block);
      ordered.push(block);

      const children = typeof block.id === 'string' ? childrenOf.get(block.id) ?? [] : [];
      const childById = new Map(children.map(child => [child.id, child]));
      const listed = (block.content ?? []).flatMap(id => childById.get(id) ?? []);
      const isListed = new Set(listed);
      const rest = children.filter(child => !isListed.has(child));

      if (rest.length > 0 && !SELF_PLACING_PARENTS.has(block.type)) {
        unlisted.set(block, rest.flatMap(child => typeof child.id === 'string' ? [child.id] : []));
      }

      appendAll(stack, [...listed, ...rest].reverse());
    }
  };

  blocks.filter(block => parentIdOf(block) === null).forEach(visit);
  // Blocks caught in a parent cycle are reachable from no root.
  blocks.forEach(visit);

  if (unlisted.size === 0 && ordered.every((block, index) => block === blocks[index])) {
    return blocks;
  }

  return ordered.map(block => {
    const extra = unlisted.get(block);

    return extra === undefined ? block : { ...block, content: [...(block.content ?? []), ...extra] };
  });
};
export { TOOL_ALIASES } from '../utils/stub-tool';

/**
 * Module that responsible for rendering Blocks on blok initialization
 */
export class Renderer extends Module {
  /**
   * Stores the detected input data format for use during save
   */
  private detectedInputFormat: DataFormatAnalysis['format'] = 'flat';

  /**
   * Promise that resolves when an in-progress render operation completes.
   * Used by Saver to wait for render to finish before reading blocks.
   * null when no render is in progress.
   */
  public pendingRender: Promise<void> | null = null;

  /**
   * Decoded URL hash fragment that could not be scrolled to at init time
   * because the target block was not yet in the DOM.
   * Set by Blok constructor; consumed (and cleared) by BlocksAPI.render().
   */
  public pendingHashScroll: string | null = null;

  /**
   * Resolve function for the current pendingRender promise.
   * Called when the render operation is done (in finally block).
   */
  private resolvePendingRender: (() => void) | null = null;

  /** Renders in flight. Renders can overlap: renderFromHTML has no save prologue. */
  private renderDepth = 0;

  /**
   * Signals that a render operation is starting.
   * Overlapping renders share ONE pendingRender: a waiter that took it during
   * the first must not be left on a promise nobody resolves.
   */
  public markRenderStart(): void {
    this.renderDepth += 1;
    if (this.pendingRender !== null) {
      return;
    }
    this.pendingRender = new Promise<void>((resolve) => {
      this.resolvePendingRender = resolve;
    });
  }

  /**
   * Signals that a render operation has completed.
   * Resolves pendingRender once the last overlapping render ends.
   */
  public markRenderEnd(): void {
    if (this.renderDepth === 0) {
      return;
    }
    this.renderDepth -= 1;
    if (this.renderDepth > 0) {
      return;
    }
    this.resolvePendingRender?.();
    this.resolvePendingRender = null;
    this.pendingRender = null;
  }

  /**
   * Get the detected input format
   */
  public getDetectedInputFormat(): DataFormatAnalysis['format'] {
    return this.detectedInputFormat;
  }

  /**
   * Renders passed blocks as one batch
   * @param blocksData - blocks to render
   * @param options - render behaviour
   * @param options.skipYjsSync - rebuild the view only, leaving the Yjs
   *   document (and with it the undo history) exactly as it is. Used when the
   *   blocks being rendered are the ones already in the document and only
   *   their DOM has to be produced again — see `repaintBlocks`.
   */
  public render(blocksData: OutputBlockData[], options: { skipYjsSync?: boolean } = {}): Promise<void> {
    const { wrapper } = this.Blok.UI.nodes;

    /**
     * Flip the render-readiness gate off synchronously: while a (re-)render is
     * in flight the previously rendered content may already be cleared.
     */
    wrapper.removeAttribute(DATA_ATTR.rendered);

    return new Promise((resolve) => {
      const renderedCount = this.insertRenderedBlocks(blocksData, options);
      // After the insert, which may throw: a hold nobody ends would hold back every editor on the page.
      const releaseMedia = holdEarlyMedia();

      // Optional: unit fixtures build the Renderer without the module.
      this.Blok.ModificationsObserver?.awaitTouches();

      /**
       * Wait till browser will render inserted Blocks and resolve a promise
       */
      window.requestIdleCallback(() => {
        // Toolbars and block listeners must be there when isReady resolves.
        setupSlicesOf(this.eventsDispatcher).finishInParts(() => {
          // First: the host's code below may throw.
          releaseMedia();
          wrapper.setAttribute(DATA_ATTR.rendered, '');
          this.eventsDispatcher.emit(BlocksRendered, { count: renderedCount });
          this.config.onAfterRender?.(this.Blok.API.methods);
          resolve();
        });
      }, { timeout: 2000 });
    });
  }

  /**
   * Inserts the given blocks (or a single default block when the input is
   * empty) and returns the number of top-level blocks rendered in this batch.
   * @param blocksData - blocks to render
   * @param options - render behaviour
   * @param options.skipYjsSync - see `render`
   */
  private insertRenderedBlocks(blocksData: OutputBlockData[], options: { skipYjsSync?: boolean } = {}): number {
    const { Tools, BlockManager } = this.Blok;

    const inputBlocks = this.resolveRenderSource(blocksData, options);
    const rendersSharedDocument = inputBlocks !== blocksData;

    // Give consumers a chance to transform the blocks array before anything is
    // rendered — e.g. to run app-specific legacy-data migrations inside Blok.
    // Runs on the raw saved shape (before format analysis / hierarchical
    // expansion) so the hook sees exactly what was passed to render().
    const hookedBlocks = this.config.onBeforeRender !== undefined
      ? this.config.onBeforeRender(inputBlocks)
      : inputBlocks;

    // Host-supplied per-type data migrations (`config.migrations`) run HERE —
    // before format analysis — so `dataModel: 'auto'` inspects the POST-migration
    // shape. Applying them later (at composeBlock time) let 'auto' detect the
    // pre-migration legacy format and collapse the document back to that shape on
    // save, quietly undoing the migration. Rules are contractually pure and
    // idempotent, so the composeBlock pass (which also covers blocks inserted
    // through the API later) can safely see already-migrated data.
    const sourceBlocks = this.config.migrations !== undefined
      ? migrateBlocks(hookedBlocks, this.config.migrations, (type, error) => {
        logLabeled(`Migration for «${type}» blocks failed; keeping stored data.`, 'warn', error);
      })
      : hookedBlocks;

    if (sourceBlocks.length === 0) {
      /**
       * Under collaboration the document — not this call — owns the floor.
       *
       * The insert below writes to the Yjs document (`BlockManager.insert`
       * has no `skipYjsSync` here, and forwarding one would only trade the
       * write for a DOM-only block whose typing is silently dropped), and the
       * id it generates is RANDOM. Every peer running a view rebuild against
       * an empty document would author its own paragraph, they would all
       * converge, and a room would end up with one paragraph per peer.
       *
       * Collaboration seeds the first block itself, ONCE per session, behind
       * a guard no view rebuild can re-open — see `seedEmptyDocument`. Leaving
       * the editor with no blocks here is what lets that run: its guard is the
       * document still being empty.
       */
      if (this.Blok.Collaboration?.isEnabled ?? false) {
        return 0;
      }

      // Still a document render, not an authoring gesture: the default block is
      // what an empty document IS, so a container tool must not treat it as
      // "the author just made me".
      BlockManager.insert({ origin: 'load' });

      // Every other render clears history in `fromJSON`; this branch never reaches it.
      // After the insert: the insert itself is a tracked write.
      if (options.skipYjsSync !== true) {
        this.Blok.YjsManager.clear();
      }

      return 1;
    }

    // Analyze and potentially transform the input data
    const dataModelConfig = this.config.dataModel || 'auto';
    const analysis = analyzeDataFormat(sourceBlocks);
    this.detectedInputFormat = analysis.format;

    // Transform to hierarchical if config requires it
    // Not in a shared document: this render writes nothing to it, so typing in
    // blocks made here is lost. A table makes and writes its own cell blocks; the
    // other blocks are only shown.
    const isOnlyShown = (block: OutputBlockData): boolean => rendersSharedDocument && holdsWordsOfOthers(block);
    const isKept = (block: OutputBlockData): boolean =>
      isOnlyShown(block) || (rendersSharedDocument && block.type === 'table');
    const hierarchicalBlocks = shouldExpandToHierarchical(dataModelConfig, analysis.format)
      ? expandToHierarchical(sourceBlocks, { keep: isKept })
      : sourceBlocks;

    // After expansion: legacy paths (items[].content, toggleList.title, body.blocks)
    // only become tool fields here. Before `sanitizeToolData` below: it would
    // HTML-parse a segment's plain text.
    const resolveTool = (name: string): BlockToolAdapter | undefined => Tools.blockTools.get(name);
    const expandedBlocks = hierarchicalBlocks.map(block => {
      const data = richTextInputToHtml(resolveTool(block.type), block.data, resolveTool);

      return data === block.data ? block : { ...block, data };
    });

    // Recover migrated cells whose text a pre-fix save detached to root:
    // re-attach `cell-<row>-<col>`-id orphans back into their empty cell.
    // Runs before normalize so reclaimed refs get parented in the same pass.
    const reclaimedBlocks = reclaimDetachedTableCells(expandedBlocks);

    // Tables persist child references via `data.content[r][c].blocks = [<id>]`
    // rather than an explicit `parent` field on each child. Pre-normalize
    // those parent references so downstream code that gates on parentId
    // (read-only cell mounter, saver filter, hierarchy queries) correctly
    // recognizes the children as belonging to their table.
    const processedBlocks = toDepthFirstOrder(normalizeTableChildParents(reclaimedBlocks));

    // Note: Yjs data layer is loaded via BlockManager.insertMany() with the correct block IDs

    /**
     * Track seen IDs to detect and resolve duplicates
     */
    const seenIds = new Set<string>();
    const cleaner = createTextCleaner(new LastRunMemo());

    /**
     * Create Blocks instances
     */
    const blocks = processedBlocks.map((blockData: OutputBlockData) => {
      const { tunes, parent, content, lastEditedAt, lastEditedBy, lastEditedWith, createdAt, createdBy, createdWith } = blockData;
      // Wire DTOs may carry `id: null` — normalize to undefined so the block
      // factory generates a fresh id and null ids never collide as "duplicates".
      const incomingId = blockData.id ?? undefined;
      const hasDuplicateId = incomingId !== undefined && seenIds.has(incomingId);

      if (hasDuplicateId) {
        logLabeled(`Duplicate block id «${incomingId}» replaced with a generated id to ensure uniqueness`, 'warn');
      }

      const id = hasDuplicateId ? generateBlockId() : incomingId;

      if (id !== undefined) {
        seenIds.add(id);
      }
      const originalTool = blockData.type;

      /**
       * Validate that block data has the expected shape.
       * Since OutputBlockData<Data> defaults to `any` for Data, we need to narrow the type.
       */
      const isValidBlockData = (data: unknown): data is Record<string, unknown> => {
        return typeof data === 'object' && data !== null;
      };

      const blockToolData = isValidBlockData(blockData.data) ? blockData.data : {};

      const availabilityResult = isOnlyShown(blockData)
        ? { tool: Tools.stubTool, data: composeOldShapeData(originalTool, blockToolData, id) }
        : resolveBlockTool(Tools, (name) => Tools.available.has(name), originalTool, blockToolData, id);

      if (availabilityResult.tool === Tools.stubTool && originalTool !== Tools.stubTool && !isOnlyShown(blockData)) {
        logLabeled(`Tool «${originalTool}» is not found. Check 'tools' property at the Blok config.`, 'warn');
      }

      const buildBlock = (tool: string, data: BlockToolData): Block => {
        try {
          return BlockManager.composeBlock({
            id,
            tool,
            data,
            tunes,
            parentId: parent,
            contentIds: content,
            lastEditedAt,
            lastEditedBy,
            lastEditedWith,
            createdAt,
            createdBy,
            createdWith,
            // Restoring a stored document: whatever children the data declares
            // are authoritative, so container tools must not seed defaults.
            origin: 'load',
          });
        } catch (error) {
          log(`Block «${tool}» skipped because of plugins error`, 'error', {
            data,
            error,
          });

          /**
           * If tool throws an error during render, we should render stub instead of it
           */
          const stubData = composeStubData(Tools, tool, data, id);

          return BlockManager.composeBlock({
            id,
            tool: Tools.stubTool,
            data: stubData,
            tunes,
            parentId: parent,
            contentIds: content,
            lastEditedAt,
            lastEditedBy,
            lastEditedWith,
            createdAt,
            createdBy,
            createdWith,
            origin: 'load',
          });
        }
      };

      /**
       * Stored data is untrusted: it may come from a legacy editor, an older
       * tool version, or hand-edited JSON that never round-tripped through
       * save(). Apply the same tool sanitize config the Saver applies, so
       * markup disallowed at save time (e.g. a raw <iframe> inside paragraph
       * text) can never reach a tool's innerHTML sink at render time.
       * Stub blocks are skipped — their data wraps the original payload for
       * restoring once the missing tool is registered.
       */
      const renderData = availabilityResult.tool === Tools.stubTool
        ? availabilityResult.data
        : this.sanitizeToolData(availabilityResult.tool, availabilityResult.data, cleaner);

      return buildBlock(availabilityResult.tool, renderData);
    });

    /**
     * Insert batch of Blocks
     */
    BlockManager.insertMany(blocks, 0, { skipYjsSync: options.skipYjsSync === true });
    migrateMarkColors(this.Blok.UI.nodes.redactor);

    // Apply the editor's `link` config (target / rel / transformHref) to every
    // anchor coming from stored block HTML, mirroring the interactive Link
    // inline tool. Without this, link config only governs links the user
    // creates by hand — anchors from saved articles keep their stored attrs.
    if (this.config.link !== undefined) {
      applyLinkConfig(this.Blok.UI.nodes.redactor, this.config.link);
    }

    // After the rewrites above, so the document takes the DOM they produced.
    // A view rebuild adds the missing keys only, never overwriting a value
    // with our sanitised one. A rebuild from the shared document only records
    // the keys: its blocks belong to their authors, and a receiver's default
    // races the author's own choice of that key.
    BlockManager.normalizeRenderedBlocks(rendersSharedDocument
      ? { recordOnly: true, cleaner }
      : { onlyMissingKeys: options.skipYjsSync === true, cleaner });

    return blocks.length;
  }

  /**
   * What a render call actually renders.
   *
   * Ordinary renders render the caller's blocks. A COLLABORATION VIEW REBUILD —
   * `skipYjsSync`, which under collaboration is the only kind of render there
   * is (`blocks.render()` is refused, and the boot render never runs) — renders
   * the Yjs document instead, whenever the document holds anything. The shared
   * document is the authority; the caller's array is a local snapshot that is
   * wrong in two ways this costs nothing to avoid:
   *
   * - It comes from `Saver.save()`, which DROPS a block whose `validate()`
   *   rejects it. The one block a fresh room is seeded with is an empty
   *   paragraph, so the first read-only transition in a brand-new room saved
   *   `[]` and blanked an editor whose document had content.
   * - It is captured before an `await`, so a lineage reset landing mid-rebuild
   *   re-rendered the PRE-RESET blocks into the fresh document.
   *
   * The one exemption is the degraded view: while `config.data` is on screen as
   * "here is what we last saw", the document is empty ON PURPOSE — the session
   * has never synced — and the blocks the caller passed are the only content
   * there is.
   *
   * Rendering the document costs nothing when the two agree: the blocks keep
   * their ids, and `skipYjsSync` means nothing is written back.
   * @param blocksData - blocks the caller asked to render
   * @param options - render behaviour
   * @param options.skipYjsSync - see `render`
   */
  private resolveRenderSource(
    blocksData: OutputBlockData[],
    options: { skipYjsSync?: boolean }
  ): OutputBlockData[] {
    const collaboration = this.Blok.Collaboration;
    const isCollaborating = collaboration?.isEnabled ?? false;
    const isShowingLastKnown = collaboration?.isDegraded ?? false;

    if (options.skipYjsSync !== true || !isCollaborating || isShowingLastKnown) {
      return blocksData;
    }

    return this.Blok.YjsManager.toJSON();
  }

  /**
   * Clean stored block data with the tool's sanitize config (plus the global
   * sanitizer) before it reaches the tool's render sink — mirror of the
   * Saver's sanitizeExtractedData pass. Tools without a sanitize config keep
   * their markup unchanged (same as on save), but still get the unconditional
   * URL-scheme safety pass.
   * @param tool - resolved tool name the block will be rendered with
   * @param data - stored block data
   * @param cleaner - the cleaner of this render
   */
  private sanitizeToolData(tool: string, data: BlockToolData, cleaner: TextCleaner): BlockToolData {
    const { Tools } = this.Blok;

    const [sanitized] = sanitizeBlocks(
      [{ tool, data }],
      (name) => Tools.blockTools.get(name)?.sanitizeConfig,
      this.config.sanitizer,
      cleaner
    );

    // URL-scheme safety must not depend on the tool declaring a sanitize
    // config: run the scheme-only pass unconditionally (tag allowlisting
    // stays opt-in per tool). Also rebuilds the data containers, so stored
    // caller-owned objects are never retained by reference.
    return stripUnsafeUrlsDeep(sanitized.data, Tools.blockTools.get(tool)?.sanitizeConfig, cleaner.safeTexts);
  }
}
