import type { BlockToolAdapter } from './block';
import type { InlineToolAdapter } from './inline';
import type { BlockTuneAdapter } from './tune';

import type { ToolsCollection as ToolsCollectionInterface } from '@/types/tools/adapters/tools-collection';


export type ToolClass = BlockToolAdapter | InlineToolAdapter | BlockTuneAdapter;

/**
 * Class to store Blok Tools
 */
export class ToolsCollection<V extends ToolClass = ToolClass> extends Map<string, V> implements ToolsCollectionInterface<V> {
  /** The by-type collections handed out since the last change. Saving asks for one per block. */
  private views: Map<string, unknown> | undefined = new Map();

  public override set(name: string, tool: V): this {
    // Unset while Map's own constructor fills this collection.
    this.views?.clear();

    return super.set(name, tool);
  }

  public override delete(name: string): boolean {
    this.views?.clear();

    return super.delete(name);
  }

  public override clear(): void {
    this.views?.clear();
    super.clear();
  }

  /**
   * Returns Block Tools collection
   */
  public get blockTools(): ToolsCollection<BlockToolAdapter> {
    return this.view('blockTools', () => new ToolsCollection<BlockToolAdapter>(Array
      .from(this.entries())
      .filter(([, tool]) => tool.isBlock()) as [string, BlockToolAdapter][]));
  }

  /**
   * Returns Inline Tools collection
   */
  public get inlineTools(): ToolsCollection<InlineToolAdapter> {
    return this.view('inlineTools', () => new ToolsCollection<InlineToolAdapter>(Array
      .from(this.entries())
      .filter(([, tool]) => tool.isInline()) as [string, InlineToolAdapter][]));
  }

  /**
   * Returns Block Tunes collection
   */
  public get blockTunes(): ToolsCollection<BlockTuneAdapter> {
    return this.view('blockTunes', () => new ToolsCollection<BlockTuneAdapter>(Array
      .from(this.entries())
      .filter(([, tool]) => tool.isTune()) as [string, BlockTuneAdapter][]));
  }

  /**
   * Returns internal Tools collection
   */
  public get internalTools(): ToolsCollection<V> {
    const tools = Array
      .from(this.entries())
      .filter(([, tool]) => tool.isInternal);

    return new ToolsCollection<V>(tools);
  }

  /**
   * Returns Tools collection provided by user
   */
  public get externalTools(): ToolsCollection<V> {
    const tools = Array
      .from(this.entries())
      .filter(([, tool]) => !tool.isInternal);

    return new ToolsCollection<V>(tools);
  }

  /** The collection made last time for `type`, or a new one. */
  private view<T extends ToolClass>(type: string, make: () => ToolsCollection<T>): ToolsCollection<T> {
    const known = this.views?.get(type) as ToolsCollection<T> | undefined;
    const collection = known ?? make();

    if (known === undefined) {
      this.views?.set(type, collection);
    }

    return collection;
  }
}
