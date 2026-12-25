// packages/angular/src/block-portal-registry.ts
import {
  ApplicationRef,
  createComponent,
  effect,
  EnvironmentInjector,
  ErrorHandler,
  Injector,
  signal,
  TemplateRef,
  untracked,
  type ChangeDetectorRef,
  type EffectRef,
  type Signal,
  type StaticProvider,
  type Type,
  type ViewRef,
  type WritableSignal,
} from '@angular/core';

import type { Blok } from '@/types';

import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from './block-context';
import { BLOK_EDITOR_INSTANCE } from './blok-instance';

/**
 * Tool-config key carrying the editor's portal registry into a
 * `createAngularBlock` tool. The tool is constructed by CORE (outside any Angular
 * injection context), so it cannot `inject()` — the directive injects the
 * editor-scoped registry through each Angular-block tool's `config`, and the tool
 * reads it back from there.
 */
export const BLOK_PORTAL_REGISTRY_CONFIG_KEY = '__blokAngularPortalRegistry';

/** Tool-config key with the name the tool is registered under, for its live config. */
export const BLOK_TOOL_NAME_CONFIG_KEY = '__blokAngularToolName';

/**
 * The options of a tool, without the keys the adapter adds.
 * @param config - the config core gave the tool
 */
export const publicToolConfig = (config: Record<string, unknown>): Record<string, unknown> => {
  const { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: _registry, [BLOK_TOOL_NAME_CONFIG_KEY]: _name, ...own } = config;

  return own;
};

/** What a host element can show: a component, or a template of another one. */
export type PortalContent = Type<unknown> | TemplateRef<unknown>;

/** One mounted view: the Blok-owned host it renders into. */
export interface BlockPortalEntry {
  hostEl: HTMLElement;
  component: PortalContent;
  /** The block's context. Only blocks have one. */
  context?: AngularBlockRenderContext<unknown>;
  /** What the view can inject, besides the block context and the editor. */
  providers?: StaticProvider[];
}

interface MountedView {
  viewRef: ViewRef;
  changeDetectorRef: ChangeDetectorRef;
  destroy(): void;
}

/**
 * Per-editor registry of Angular blocks. Mounts each authored component directly
 * into its core-owned host via `createComponent({ hostElement })` (the Teleport
 * analog) and enrolls it in `ApplicationRef` for change detection. A plain Map —
 * Angular has no reactive-proxy hazard, so no `markRaw` equivalent is needed.
 */
export interface BlockPortalRegistry {
  /** Mount (or replace) the component for `id` into `entry.hostEl`. */
  register(id: string, entry: BlockPortalEntry): void;
  /**
   * Detach + destroy the component for `id`. Safe (no-op) when absent.
   *
   * Pass the caller's own `hostEl` to make the teardown OWNERSHIP-CHECKED: the
   * mount is destroyed only when it is still the one that host registered. Core
   * composes a replacement block (which registers under the SAME id) BEFORE it
   * destroys the block it replaces, so a superseded tool's `removed()`/
   * `destroy()` teardown arrives after the live mount already exists — without
   * the check it destroys that live componentRef and clears its host.
   */
  unregister(id: string, hostEl?: HTMLElement): void;
  /** Re-run change detection on the block's component (in-place update). */
  flush(id: string): void;
  /**
   * Run `callback` now and again whenever a signal it reads changes, until the
   * block is unmounted.
   * @returns false when the block is not mounted
   */
  watch(id: string, callback: () => void): boolean;
  /** The options of a tool that changed since the editor was built, or undefined while they are the same. */
  toolConfig(toolName: string): Signal<Record<string, unknown> | undefined>;
  setToolConfig(toolName: string, config: Record<string, unknown>): void;
  /**
   * Draws `content` once.
   * @returns its markup, or null when it throws
   */
  renderMarkup(content: PortalContent): string | null;
  /** Detach + destroy every mounted block (editor teardown / recreate). */
  destroyAll(): void;
}

/** Comments mark Angular's own places in a template. */
const removeComments = (root: HTMLElement): void => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];

  while (walker.nextNode()) {
    comments.push(walker.currentNode);
  }
  comments.forEach((comment) => comment.parentNode?.removeChild(comment));
};

/**
 * Create a fresh portal registry bound to a live Angular environment. One per
 * editor instance (associated via the registry map). The injectors/appRef are
 * passed in (captured by the directive in an injection context) because the
 * registry itself is built outside one.
 *
 * `editor` is the directive's own instance signal. It is passed at CREATION
 * (before the editor exists) rather than set later precisely because it is a
 * signal: blocks mounted during boot read null and re-read the real instance
 * once it resolves.
 * @param envInjector - the app environment injector (parent of each block's)
 * @param appRef - the ApplicationRef each mounted block view is attached to
 * @param errorHandler - where a throwing author component is reported
 * @param editor - signal of the live Blok instance, published to blocks via
 *   {@link BLOK_EDITOR_INSTANCE}; omit for registries with no editor to publish
 * @param hostInjector - injector of the element the editor sits on, so a block
 *   sees providers of the components around the editor
 */
export const createBlockPortalRegistry = (
  envInjector: EnvironmentInjector,
  appRef: ApplicationRef,
  errorHandler: ErrorHandler,
  editor?: Signal<Blok | null>,
  hostInjector: Injector = envInjector
): BlockPortalRegistry => {
  interface Mount {
    entry: BlockPortalEntry;
    injector: Injector;
    /** Null when the component's constructor threw. */
    ref: MountedView | null;
    /** True when the first render stopped halfway, so parts of the view are missing for good. */
    halfBuilt: boolean;
    watchers: EffectRef[];
  }

  const mounted = new Map<string, Mount>();
  const toolConfigs = new Map<string, WritableSignal<Record<string, unknown> | undefined>>();

  const toolConfigSignal = (toolName: string): WritableSignal<Record<string, unknown> | undefined> => {
    const known = toolConfigs.get(toolName) ?? signal<Record<string, unknown> | undefined>(undefined);

    toolConfigs.set(toolName, known);

    return known;
  };

  // Change detection runs outside NgZone here; a throwing author component must
  // degrade to a blank holder, not break core's block insertion.
  const safe = (fn: () => void): boolean => {
    try {
      fn();

      return true;
    } catch (error) {
      errorHandler.handleError(error);

      return false;
    }
  };

  const teardown = (id: string, ownerHostEl?: HTMLElement): void => {
    const entry = mounted.get(id);

    if (entry === undefined) {
      return;
    }

    const { ref, injector, watchers } = entry;
    const { hostEl } = entry.entry;

    // A superseded owner may not destroy the mount that replaced it.
    if (ownerHostEl !== undefined && hostEl !== ownerHostEl) {
      return;
    }

    mounted.delete(id);
    watchers.forEach((watcher) => watcher.destroy());
    if (ref !== null) {
      appRef.detachView(ref.viewRef);
      ref.destroy();
    }
    // `Injector.create({ parent })` returns an injector that is NOT torn down by
    // `ref.destroy()`. We must destroy it explicitly to prevent one small injector
    // accumulating per block over a long editor session.
    const destroyable = injector as Injector & { destroy?: () => void };
    destroyable.destroy?.();
    // createComponent({ hostElement }) renders INTO an external div. Angular's
    // destroy() tears down the component instance and CD but does NOT clear the
    // host's DOM children — we must do it explicitly.
    hostEl.replaceChildren();
  };

  /**
   * Tells the two kinds of failed first render apart. A bad binding throws again
   * and heals by itself with good data. A child that failed to build does not
   * throw again: Angular leaves it out.
   */
  const passesOnRetry = (ref: MountedView): boolean => {
    try {
      ref.changeDetectorRef.detectChanges();

      return true;
    } catch {
      return false;
    }
  };

  const createView = (content: PortalContent, injector: Injector, hostEl: HTMLElement): MountedView => {
    if (content instanceof TemplateRef) {
      const viewRef = content.createEmbeddedView({}, injector);

      hostEl.append(...(viewRef.rootNodes as Node[]));

      return { viewRef, changeDetectorRef: viewRef, destroy: () => viewRef.destroy() };
    }

    const ref = createComponent(content, {
      environmentInjector: envInjector,
      elementInjector: injector,
      hostElement: hostEl,
    });

    return { viewRef: ref.hostView, changeDetectorRef: ref.changeDetectorRef, destroy: () => ref.destroy() };
  };

  const mount = (id: string, entry: BlockPortalEntry): Mount => {
    // Idempotent: replace any prior mount for this id.
    teardown(id);

    // An element injector is destroyed with the block, so no EnvironmentInjector leaks.
    const injector = Injector.create({
      providers: [
        ...(entry.context === undefined ? [] : [{ provide: BLOK_BLOCK_CONTEXT, useValue: entry.context }]),
        ...(entry.providers ?? []),
        // Per-EDITOR, so two editors on one page each publish their own
        // instance to their own blocks.
        ...(editor === undefined
          ? []
          : [{ provide: BLOK_EDITOR_INSTANCE, useValue: editor }]),
      ],
      parent: hostInjector,
    });
    const record: Mount = { entry, injector, ref: null, halfBuilt: false, watchers: [] };

    mounted.set(id, record);

    const rendered = safe(() => {
      const ref = createView(entry.component, injector, entry.hostEl);

      record.ref = ref;
      appRef.attachView(ref.viewRef);
      // createComponent does not auto-run CD; render synchronously into the
      // (still-detached) host before core inserts it into the document.
      ref.changeDetectorRef.detectChanges();
    });

    if (!rendered && record.ref !== null) {
      record.halfBuilt = passesOnRetry(record.ref);
    }

    return record;
  };

  return {
    register(id: string, entry: BlockPortalEntry): void {
      mount(id, entry);
    },
    unregister(id: string, hostEl?: HTMLElement): void {
      teardown(id, hostEl);
    },
    flush(id: string): void {
      const entry = mounted.get(id);

      if (entry === undefined) {
        return;
      }

      if (entry.ref === null || entry.halfBuilt) {
        const watchers = entry.watchers.splice(0);
        const { hostEl } = entry.entry;
        const { parentNode, nextSibling } = hostEl;

        teardown(id);
        // Angular takes the host out of the page together with the component.
        if (parentNode !== null && hostEl.parentNode === null) {
          parentNode.insertBefore(hostEl, nextSibling);
        }
        mount(id, entry.entry).watchers.push(...watchers);

        return;
      }

      const { changeDetectorRef } = entry.ref;

      safe(() => changeDetectorRef.detectChanges());
    },
    watch(id: string, callback: () => void): boolean {
      const entry = mounted.get(id);

      if (entry === undefined) {
        return false;
      }

      // untracked: Angular forbids creating an effect inside another one.
      // envInjector: a view effect would wait for the block's own change detection.
      entry.watchers.push(untracked(() => effect(callback, { injector: envInjector, manualCleanup: true })));

      return true;
    },
    toolConfig(toolName: string): Signal<Record<string, unknown> | undefined> {
      return toolConfigSignal(toolName);
    },
    setToolConfig(toolName: string, config: Record<string, unknown>): void {
      toolConfigSignal(toolName).set(config);
    },
    renderMarkup(content: PortalContent): string | null {
      const hostEl = document.createElement('div');
      const drawn: { view: MountedView | null } = { view: null };
      const rendered = safe(() => {
        drawn.view = createView(content, hostInjector, hostEl);
        drawn.view.changeDetectorRef.detectChanges();
      });
      // A copy: Angular still needs its comments to destroy the view.
      const copy = document.importNode(hostEl, true);

      drawn.view?.destroy();
      removeComments(copy);

      return rendered ? copy.innerHTML.trim() : null;
    },
    destroyAll(): void {
      for (const id of Array.from(mounted.keys())) {
        teardown(id);
      }
    },
  };
};
