/**
 * @class BlockFactory
 * @classdesc Creates Block instances with proper configuration
 * @module BlockFactory
 */
import type { BlokModules } from '../../../types-internal/blok-modules';
import { Block } from '../../block';
import { ToolNotFoundError } from '../../errors/tool-not-found';
import type { BlokEventMap } from '../../events';
import type { BlockToolAdapter } from '../../tools/block';
import type { ToolsCollection } from '../../tools/collection';
import type { EventsDispatcher } from '../../utils/events';
import { log } from '../../utils';
import { cutSelfReferences } from '../../utils/clone-output-blocks';
import { isSheetLoaded, loadSheets, toolSheets } from '../../utils/lazy-styles';
import { composeStubData } from '../../utils/stub-tool';
import { applyBlockMigration } from '../../migration/block-migrations';
import type { BlockMigrations } from '../../migration/block-migrations';
import { richTextInputToHtml } from '../../utils/rich-text-input';
import type { API } from '../api';

import type { BlockOrigin } from '../../../../types';
import type { ComposeBlockOptions } from './types';

/**
 * Dependencies needed by BlockFactory
 */
export interface BlockFactoryDependencies {
  /** Blok API instance */
  API: API;
  /** Events dispatcher */
  eventsDispatcher: EventsDispatcher<BlokEventMap>;
  /** Map of available block tools */
  tools: ToolsCollection<BlockToolAdapter>;
  /** All module instances */
  moduleInstances: BlokModules;
  /**
   * Host-supplied per-type block-migration rules from editor config
   * (`config.migrations`). Applied at load, after each Tool's own `upgradeData`.
   */
  migrations?: BlockMigrations;
  /** Called with every Block built here, before it joins the document. */
  onComposed?: (block: Block, origin: BlockOrigin) => void;
}

/**
 * BlockFactory creates Block instances with proper configuration
 */
export class BlockFactory {
  private readonly dependencies: BlockFactoryDependencies;
  private readonly bindBlockEvents: (block: Block) => void;
  private readonly bindBlockChanges: (block: Block) => void;

  /**
   * Get the current read-only state from ReadOnly module
   */
  private get readOnlyState(): boolean {
    return this.dependencies.moduleInstances.ReadOnly.isEnabled;
  }

  /**
   * @param dependencies - Required dependencies
   * @param bindBlockEvents - Function to bind events to a block
   * @param bindBlockChanges - Function to subscribe to a block's changes; runs at once
   */
  constructor(
    dependencies: BlockFactoryDependencies,
    bindBlockEvents: (block: Block) => void,
    bindBlockChanges: (block: Block) => void
  ) {
    this.dependencies = dependencies;
    this.bindBlockEvents = bindBlockEvents;
    this.bindBlockChanges = bindBlockChanges;
  }

  /**
   * Creates Block instance by tool name
   * @param options - block creation options
   * @returns {Block}
   */
  public composeBlock(options: ComposeBlockOptions): Block {
    const {
      tool: name,
      data = {},
      id,
      tunes: tunesData = {},
      parentId,
      contentIds,
      bindEventsImmediately = false,
      lastEditedAt,
      lastEditedBy,
      lastEditedWith,
      createdAt,
      createdBy,
      createdWith,
      origin = 'api',
      replaySource,
    } = options;

    const tool = this.dependencies.tools.get(name);

    if (tool === undefined) {
      throw new ToolNotFoundError(name, `Could not compose Block. Tool «${name}» not found.`);
    }

    const sheets = toolSheets(tool.toolClass);

    // A page that is read loads only the sheets its document needed at first.
    if (!sheets.every(isSheetLoaded)) {
      void loadSheets(sheets);
    }

    // Give the Tool a chance to upgrade a legacy data shape it once wrote into
    // the shape it reads today — the per-tool migration core's global grammar
    // cannot know about (columns, custom media). No-op unless the Tool declares
    // a static `upgradeData`; a throwing hook falls back to the stored data.
    const resolveTool = (toolName: string): BlockToolAdapter | undefined => this.dependencies.tools.get(toolName);
    const upgradedData = tool.upgradeData(richTextInputToHtml(tool, cutSelfReferences(data ?? {}), resolveTool));

    // Apply the host's own config-level migration for this type on top of the
    // Tool's `upgradeData` — the rules a host declares from the OUTSIDE for a
    // tool it doesn't own (or its own tool without editing the class). A
    // throwing rule falls back to the pre-migration data, never a blank editor.
    // Converted again: a host migration may itself return segments.
    const migratedData = richTextInputToHtml(tool, applyBlockMigration(
      name,
      upgradedData,
      this.dependencies.migrations,
      (migratedType, error) => log(`Migration for block «${migratedType}» threw; loading the block with its stored data instead.`, 'warn', error)
    ), resolveTool);

    const block = new Block({
      id,
      // Wire DTOs (e.g. Editor.js backends) may carry `data: null`; the
      // destructuring default above only covers `undefined`.
      data: migratedData,
      tool,
      api: this.dependencies.API,
      readOnly: this.readOnlyState,
      tunesData,
      parentId,
      contentIds,
      bindMutationWatchersImmediately: bindEventsImmediately,
      lastEditedAt,
      lastEditedBy,
      lastEditedWith,
      createdAt,
      createdBy,
      createdWith,
      origin,
      replaySource,
    }, this.dependencies.eventsDispatcher);

    this.dependencies.onComposed?.(block, origin);

    if (this.readOnlyState) {
      return block;
    }

    // Only the DOM listeners wait for idle (one scan of the listener list per
    // block). A change the tool dispatches meanwhile would be lost.
    this.bindBlockChanges(block);

    if (bindEventsImmediately) {
      this.bindBlockEvents(block);
    } else {
      block.whenSetUp(() => this.bindBlockEvents(block));
    }

    return block;
  }

  /**
   * Build the stub that stands in for a block whose tool threw while
   * building it, as the Renderer does on load.
   * @param options - the options the failed `composeBlock` call got
   * @param error - what the tool threw
   */
  public composeStubFor(options: ComposeBlockOptions, error: unknown): Block {
    log(`Block «${options.tool}» skipped because of plugins error`, 'error', { data: options.data, error });

    const { Tools } = this.dependencies.moduleInstances;

    return this.composeBlock({
      ...options,
      tool: Tools.stubTool,
      data: composeStubData(Tools, options.tool, options.data ?? {}, options.id),
    });
  }

  /**
   * Check if a tool exists
   * @param name - tool name
   * @returns true if tool exists
   */
  public hasTool(name: string): boolean {
    return this.dependencies.tools.has(name);
  }

  /**
   * Get a tool by name
   * @param name - tool name
   * @returns tool or undefined
   */
  public getTool(name: string): ReturnType<BlockFactoryDependencies['tools']['get']> {
    return this.dependencies.tools.get(name);
  }
}
