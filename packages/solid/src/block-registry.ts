import type { ChildDecorationLedger } from '@bloklabs/core/adapters';
import type { API, BlockAPI, Blok } from '@/types';
import { blockView } from './block-root';
import { createChildWatch, type ChildWatch } from './child-watch';
import type { Accessor, Cell, Component, MountedRoot, Scope } from './runtime-contract';
import { solid } from './solid-runtime';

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

/** Any component a tool renders. The tool factory checks its props. */
export type EntryComponent = Component<never>;

export interface BlockEntryOptions {
  /** The element core owns; the component is drawn in it. */
  hostEl: HTMLElement;
  component: EntryComponent;
  /** Shown instead of `component` while the `readOnly` prop is true. It gets no `commit` and no `readOnly`. */
  viewComponent?: EntryComponent;
  /** Name every prop here, also one with no value yet: a component cannot follow a prop that is added later. */
  props: Record<string, unknown>;
  /** Props that never change. They are plain values: Solid 2 warns about a signal read in the body of a component. */
  fixed?: Record<string, unknown>;
  /** The name the tool is registered under, for live config. */
  toolName?: string;
  /** Null for anything that is not a block: an inline tool, a toolbox title. */
  scope?: BlockScope | null;
  /** Runs once in the life of the entry: the component is drawn and its child blocks are in place. */
  onMounted?: () => void;
}

/** A view has no write path, and it is always read-only. */
const NOT_IN_VIEW: readonly string[] = ['commit', 'readOnly'];

/** One component core shows: a block, an inline tool icon, a toolbox title. */
export class BlockEntry {
  public readonly hostEl: HTMLElement;
  public readonly component: EntryComponent;
  public readonly viewComponent: EntryComponent | undefined;
  public readonly toolName: string | undefined;
  public readonly scope: BlockScope | null;
  /** Getters over a signal each, and the fixed ones as values: a change of `readOnly` does not run again what reads `data`. */
  public readonly props: Record<string, unknown> = {};
  public readonly viewProps: Record<string, unknown> = {};

  private readonly onMounted: (() => void) | undefined;
  private readonly cells = new Map<string, Cell<unknown>>();
  /** The newest value of each prop. A signal of Solid 2 shows it only after a flush. */
  private readonly latest: Record<string, unknown> = {};
  private root: MountedRoot | null = null;
  private isLive = false;
  private isSignalled = false;

  constructor(options: BlockEntryOptions) {
    this.hostEl = options.hostEl;
    this.component = options.component;
    this.viewComponent = options.viewComponent;
    this.toolName = options.toolName;
    this.scope = options.scope ?? null;
    this.onMounted = options.onMounted;
    Object.entries(options.fixed ?? {}).forEach(([key, value]) => this.expose(key, { enumerable: true, value }));
    this.patch(options.props);
  }

  /**
   * Change props and draw now. When core calls from inside an effect of the host,
   * the DOM is right only when that effect ends.
   */
  public patch(next: Record<string, unknown>): void {
    Object.assign(this.latest, next);
    if (!this.isLive) {
      this.renew(Object.keys(next));

      return;
    }
    // First the writes of the host, so ours does not join their wait for a fetch.
    solid.settle();
    this.write(Object.keys(next));
    solid.settle();
  }

  /**
   * For a change made in the block's own code. The host may start a fetch in the
   * same handler, and Solid 2 would hold a plain write until the fetch ends.
   */
  public patchLater(next: Record<string, unknown>): void {
    Object.assign(this.latest, next);
    solid.later(() => {
      if (this.isLive) {
        this.write(Object.keys(next));
      } else {
        this.renew(Object.keys(next));
      }
    });
  }

  public mount(scope: Scope, editor: Accessor<Blok | null>): void {
    if (this.isLive) {
      return;
    }
    this.isLive = true;
    const root = solid.mountRoot(scope, this.hostEl, blockView(this, editor), (error) => {
      console.error('[Blok] A block component threw.', error);
    });

    // `onMounted` may have removed this very block.
    if (this.isLive) {
      this.root = root;
    } else {
      root.dispose();
    }
  }

  public unmount(): void {
    const { root } = this;

    this.isLive = false;
    this.root = null;
    root?.dispose();
  }

  /** For `blockView` only. */
  public signalMounted(): void {
    // Showing a hidden editor again draws its blocks again.
    if (!this.isSignalled) {
      this.isSignalled = true;
      this.onMounted?.();
    }
  }

  private write(keys: string[]): void {
    const set = (): void =>
      keys.forEach((key) => {
        const cell = this.cells.get(key);

        if (cell === undefined) {
          this.renew([key]);
        } else {
          // From `latest`: an older `patchLater` must not win over a newer `patch`.
          cell.set(this.latest[key]);
        }
      });

    // No root yet: `onMounted` runs in the first draw on Solid 1.
    if (this.root === null) {
      set();
    } else {
      this.root.update(set);
    }
  }

  /** New signals: a component that is drawn next reads the value at once, with no flush. */
  private renew(keys: string[]): void {
    keys.forEach((key) => {
      if (!this.cells.has(key)) {
        this.expose(key, { enumerable: true, get: () => this.cells.get(key)?.get() });
      }
      this.cells.set(key, solid.cell(this.latest[key]));
    });
  }

  private expose(key: string, descriptor: PropertyDescriptor): void {
    Object.defineProperty(this.props, key, descriptor);
    if (!NOT_IN_VIEW.includes(key)) {
      Object.defineProperty(this.viewProps, key, descriptor);
    }
  }
}

/** The components of one editor. Each entry has a root of its own, in the host core gave it. */
export interface BlockRegistry {
  /**
   * Draw every entry with the contexts of this scope.
   * @param editor - what `useBlokInstance` gives inside a block
   * @returns the detach, which ends every entry and leaves the editor alone
   */
  attach(scope: Scope, editor: Accessor<Blok | null>): () => void;
  /** Add an entry, or replace the one under this id. An attached one is drawn before this returns. */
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
export const createBlockRegistry = (): BlockRegistry => {
  const entries = new Map<string, BlockEntry>();
  const toolConfigs = new Map<string, Record<string, unknown>>();
  const state: { attached: { scope: Scope; editor: Accessor<Blok | null> } | null } = { attached: null };

  // Untracked: core may render from inside an effect of the host.
  const mount = (entry: BlockEntry): void => {
    const { attached } = state;

    if (attached !== null) {
      solid.untrack(() => entry.mount(attached.scope, attached.editor));
    }
  };

  // By hand on both majors: Solid 1 does not end a root with its parent.
  const unmountAll = (): void => entries.forEach((entry) => entry.unmount());

  return {
    childWatch: createChildWatch(),
    attach(scope, editor): () => void {
      const attached = { scope, editor };

      unmountAll();
      state.attached = attached;
      entries.forEach(mount);

      return (): void => {
        if (state.attached !== attached) {
          return;
        }
        state.attached = null;
        unmountAll();
      };
    },
    register(id, entry): void {
      const liveConfig = entry.toolName === undefined ? undefined : toolConfigs.get(entry.toolName);

      entries.get(id)?.unmount();
      if (liveConfig !== undefined) {
        entry.patch({ config: liveConfig });
      }
      entries.set(id, entry);
      mount(entry);
    },
    unregister(id, hostEl): void {
      const entry = entries.get(id);

      if (entry === undefined || (hostEl !== undefined && entry.hostEl !== hostEl)) {
        return;
      }
      entries.delete(id);
      entry.unmount();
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
