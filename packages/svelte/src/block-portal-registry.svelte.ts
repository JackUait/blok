import { mount, unmount, untrack, type Component } from 'svelte';
import type { ChildDecorationLedger } from '@bloklabs/core/adapters';
import type { API, BlockAPI } from '@/types';
import { createChildWatch, type ChildWatch } from './child-watch.js';
import BlockRoot from './BlockRoot.svelte';

/** Any component a tool renders. The tool factory checks its props. */
export type BlockComponent = Component<Record<string, unknown>>;

/** What the parts of one block read from context. */
export interface BlockScope {
  block: BlockAPI;
  api: API;
  /** The child slot of the last mount. A block replaced in place moves its children from it. */
  lastSlot: { current: HTMLElement | null };
  /** What the last pass wrote on the children. It outlives a slot, so the next one can clean up. */
  ledger: ChildDecorationLedger;
  childWatch: ChildWatch;
}

export interface BlockEntryOptions {
  /** The element core owns; the component is mounted into it. */
  hostEl: HTMLElement;
  component: BlockComponent;
  /** Shown instead of `component` while the `readOnly` prop is true. */
  viewComponent?: BlockComponent;
  props: Record<string, unknown>;
  /** The name the tool is registered under, for live config. */
  toolName?: string;
  /** Null for anything that is not a block: an inline tool, a toolbox title. */
  scope?: BlockScope | null;
  /** Runs once the component is in the host. */
  onMounted?: () => void;
}

/** One mounted component. */
export class BlockEntry {
  /** Raw: a deep `$state` would proxy `data` and `config`, and both go back to core. */
  public props: Record<string, unknown> = $state.raw({});
  public handle: Record<string, unknown> | null = null;
  public readonly hostEl: HTMLElement;
  public readonly component: BlockComponent;
  public readonly viewComponent: BlockComponent | null;
  public readonly toolName: string | undefined;
  public readonly scope: BlockScope | null;
  public readonly onMounted: (() => void) | undefined;

  constructor(options: BlockEntryOptions) {
    this.hostEl = options.hostEl;
    this.component = options.component;
    this.viewComponent = options.viewComponent ?? null;
    this.toolName = options.toolName;
    this.scope = options.scope ?? null;
    this.onMounted = options.onMounted;
    this.props = options.props;
  }

  /** Merge into the props. The component updates in place. */
  public patch(props: Record<string, unknown>): void {
    this.props = { ...untrack(() => this.props), ...props };
  }
}

/**
 * The components of one editor. Each entry is its own `mount()`: a keyed
 * `{#each}` would move a block's DOM next to its neighbor's, into the wrong host.
 */
export interface BlockPortalRegistry {
  /** Mount every entry with these contexts. Returns the detach, which unmounts them. */
  attach(context: Map<unknown, unknown>): () => void;
  /** Add an entry, or replace the one under this id. */
  register(id: string, entry: BlockEntry): void;
  /**
   * Remove an entry. Pass your own `hostEl` to remove only what you registered:
   * core builds a replacement block before it destroys the old one.
   */
  unregister(id: string, hostEl?: HTMLElement): void;
  setProps(id: string, props: Record<string, unknown>): void;
  /** Set `config` on every entry of a tool, and on the ones registered later. */
  setToolConfig(toolName: string, config: Record<string, unknown>): void;
  readonly childWatch: ChildWatch;
  readonly size: number;
}

/** One per editor, so two editors on a page never mix their blocks. */
export const createBlockPortalRegistry = (): BlockPortalRegistry => {
  const entries = new Map<string, BlockEntry>();
  const toolConfigs = new Map<string, Record<string, unknown>>();
  const state: { context: Map<unknown, unknown> | null } = { context: null };

  const mountEntry = (target: BlockEntry): void => {
    const { context } = state;

    if (context === null || target.handle !== null) {
      return;
    }
    const entry = target;

    // Untracked: core may render from inside a host's effect.
    untrack(() => {
      entry.handle = mount(BlockRoot, { target: entry.hostEl, context, props: { entry } });
    });
  };

  // A mounted root belongs to nobody, so each one needs its own unmount.
  const unmountEntry = (target: BlockEntry): void => {
    const entry = target;
    const { handle } = entry;

    entry.handle = null;
    if (handle !== null) {
      unmount(handle).catch((error: unknown) => {
        console.error('[Blok] Unmounting a block component failed.', error);
      });
    }
  };

  const unmountAll = (): void => entries.forEach(unmountEntry);

  return {
    childWatch: createChildWatch(),
    attach(context): () => void {
      unmountAll();
      state.context = context;
      entries.forEach(mountEntry);

      return (): void => {
        if (state.context !== context) {
          return;
        }
        state.context = null;
        unmountAll();
      };
    },
    register(id, entry): void {
      const previous = entries.get(id);
      const liveConfig = entry.toolName === undefined ? undefined : toolConfigs.get(entry.toolName);

      if (previous !== undefined) {
        unmountEntry(previous);
      }
      if (liveConfig !== undefined) {
        entry.patch({ config: liveConfig });
      }
      entries.set(id, entry);
      mountEntry(entry);
    },
    unregister(id, hostEl): void {
      const entry = entries.get(id);

      if (entry === undefined || (hostEl !== undefined && entry.hostEl !== hostEl)) {
        return;
      }
      entries.delete(id);
      unmountEntry(entry);
    },
    setProps(id, props): void {
      entries.get(id)?.patch(props);
    },
    setToolConfig(toolName, config): void {
      toolConfigs.set(toolName, config);
      entries.forEach((entry) => {
        if (entry.toolName === toolName) {
          entry.patch({ config });
        }
      });
    },
    get size(): number {
      return entries.size;
    },
  };
};
