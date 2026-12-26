import { useState, useEffect, useRef, useMemo, useContext, type DependencyList } from 'react';
import { Blok as BlokRuntime } from '@bloklabs/core';
import { getContainer } from './container-map';
import { setHolder, removeHolder } from './holder-map';
import { deepEqual } from './deep-equal';
import { BlokDefaultsContext, mergeBlokDefaults } from './provide-blok';
import {
  createBlockPortalRegistry,
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  type BlockPortalRegistry,
} from './block-portal-registry';
import { setRegistry, removeRegistry } from './registry-map';
import { setContentBaseline, removeContentBaseline } from './content-baseline-map';
import { bindLiveToolConfigFunctions, buildLiveBlockConfig, toolConfigOf } from './live-tool-config';
import {
  createEmittedEchoWindow,
  equalsOutputData,
  normalizeReadOnlyConfig,
  toRenderableData,
} from '@bloklabs/core/adapters';
import type { Blok, LiveHandlers, OutputData, TitleConfig } from '@/types';
import type { ToolboxConfig, ToolboxConfigEntry } from '@/types/tools';
import { insideReactEffect } from './effect-scope';
import { equalsLiveConfig } from './live-config-equal';
import type { UseBlokConfig } from './types';

/**
 * The latest config rendered under one set of `deps`. Each editor's callbacks
 * read their own box, so an edit flushed while `deps` swap the document reaches
 * the host callback it was typed under, not the next document's.
 */
interface ConfigBox {
  current: UseBlokConfig;
  /** The `deps` this box was made for. */
  readonly deps: DependencyList | undefined;
  /** The last `notifier` that was set. */
  notifier?: UseBlokConfig['notifier'];
}

/** Content of an editor that React destroyed without `deps` changing. */
interface ContentSnapshot {
  box: ConfigBox;
  /** The `data` prop it was typed over: a changed prop wins over the snapshot. */
  data: UseBlokConfig['data'];
  content: OutputData;
}

interface EditorInstanceState {
  editor: Blok | null;
  holder: HTMLDivElement | null;
  destroyTimeout: ReturnType<typeof setTimeout> | null;
  isDestroyed: boolean;
  /** True once `editor.isReady` has resolved and its API surface is attached. */
  isEditorReady: boolean;
  /** The config box of the deps cycle that created this editor */
  box: ConfigBox | null;
  /**
   * The `data` prop this editor was last given. The box may already hold a
   * newer one: a hidden tree renders new props and runs no effects.
   */
  data: UseBlokConfig['data'];
}

/**
 * Whether `editor` is still the one this hook drives. A commit that changes
 * `deps` destroys the old editor in the lifecycle effect, and the effects after
 * it still hold that editor. The new one is built with the new props already.
 */
const drives = (state: EditorInstanceState, editor: Blok): boolean => state.editor === editor && !state.isDestroyed;

/**
 * Whether `deps` moved on to a document of its own. Not so when `data` stayed
 * the same or is still loading: then the old editor's last save is the newest
 * version of the document on screen.
 */
const swapsDocument = (old: ConfigBox, live: ConfigBox): boolean => {
  const { data } = live.current;

  return old !== live && data !== undefined && data !== null && !deepEqual(data, old.current.data);
};

/** What core uses for an option that has no value. */
const CORE_DEFAULTS = {
  hideToolbar: false,
  toolbarPosition: 'left',
  inlineToolbar: true,
  theme: 'auto',
  contrast: 'auto',
  width: 'narrow',
  placeholder: undefined,
} as const satisfies Partial<UseBlokConfig>;

type ResettableOption = keyof typeof CORE_DEFAULTS;

const RESETTABLE_OPTIONS = Object.keys(CORE_DEFAULTS) as ResettableOption[];

/**
 * The value to send to the editor. An option that was taken away goes back to
 * the default of core. One that never had a value sends nothing, so it cannot
 * undo what the host set through the editor.
 * @param sent - the options that have a value now; updated here
 * @param key - the option
 * @param value - its value in the latest render
 */
const valueToSend = <Key extends ResettableOption>(
  sent: Set<ResettableOption>,
  key: Key,
  value: UseBlokConfig[Key]
): UseBlokConfig[Key] | (typeof CORE_DEFAULTS)[Key] => {
  if (value !== undefined) {
    sent.add(key);

    return value;
  }

  return sent.delete(key) ? CORE_DEFAULTS[key] : undefined;
};

/**
 * Warning text for a controlled `data` change the adapter refuses to render
 * under collaboration. Kept verbatim in all three adapters (they share no code).
 * @param doc - the collaboration document id, for the reset endpoint in the text
 * @returns the message to warn with, once per adapter instance
 */
const collaborationDataIgnoredMessage = (doc?: string): string =>
  '[Blok] `data` is ignored while collaboration is on: the document lives on the sync service ' +
  'and is shared with everyone editing it, so replacing it from this editor would overwrite their work. ' +
  `To replace the whole document, call POST /sync/${doc ?? '{doc}'}/reset on your server — ` +
  'it reloads the document from your own document endpoint and every open editor picks it up. ' +
  'To change part of it, use the blocks API (insert/update/delete).';

/**
 * Inject the editor's portal registry into every `createReactBlock` tool's
 * config (vanilla tools are left untouched), returning a NEW tools object so
 * the consumer's config is never mutated. A react-block tool is constructed by
 * CORE, outside any React render, so it cannot read context — this config
 * bridge is how the tool reaches its editor-scoped registry.
 */
const isReactBlockEntry = (entry: unknown): boolean => {
  const toolClass = typeof entry === 'function' ? entry : (entry as { class?: unknown })?.class;

  return (
    typeof toolClass === 'function' &&
    (toolClass as { __isBlokReactBlock?: boolean }).__isBlokReactBlock === true
  );
};

/** React inline tools (createReactInlineTool) need the same registry bridge. */
const isReactInlineToolEntry = (entry: unknown): boolean => {
  const toolClass = typeof entry === 'function' ? entry : (entry as { class?: unknown })?.class;

  return (
    typeof toolClass === 'function' &&
    (toolClass as { __isBlokReactInlineTool?: boolean }).__isBlokReactInlineTool === true
  );
};

/**
 * The toolbox of a React block whose title is a ReactElement: a live portal
 * that only this editor's registry can host. Built once per editor and tool, so
 * a `toolbox: false` that is lifted gets the same title back.
 */
const portalToolboxOf = (
  entry: unknown,
  name: string,
  registry: BlockPortalRegistry | null,
  built: Map<string, unknown>
): unknown => {
  if (built.has(name) || registry === null) {
    return built.get(name);
  }

  const toolClass = typeof entry === 'function' ? entry : (entry as { class?: unknown } | undefined)?.class;
  const build = (toolClass as {
    __buildPortalToolbox?: (r: BlockPortalRegistry, n: string) => unknown;
  } | undefined)?.__buildPortalToolbox;
  const toolbox = typeof build === 'function' ? build(registry, name) : undefined;

  built.set(name, toolbox);

  return toolbox;
};

/**
 * The toolbox setting core gets. Core reads the class for whatever a setting
 * leaves out, and the class has no element title, so that one is added here.
 */
const toolboxFor = (
  setting: unknown,
  entry: unknown,
  name: string,
  registry: BlockPortalRegistry | null,
  built: Map<string, unknown>
): unknown => {
  if (setting === undefined) {
    return portalToolboxOf(entry, name, registry, built);
  }

  if (typeof setting !== 'object' || setting === null) {
    return setting;
  }

  const portal = portalToolboxOf(entry, name, registry, built) as ToolboxConfig | undefined;
  const withTitle = (own: ToolboxConfigEntry, titled: ToolboxConfigEntry | undefined): ToolboxConfigEntry =>
    titled?.titleEl === undefined || own.title !== undefined || own.titleEl !== undefined || own.titleKey !== undefined
      ? own
      : { ...own, titleEl: titled.titleEl };
  const own = setting as ToolboxConfig;

  // Core merges two lists or two single entries. It takes a mixed setting as it is.
  if (Array.isArray(own)) {
    return Array.isArray(portal) ? own.map((item, index) => withTitle(item, portal[index])) : own;
  }

  return Array.isArray(portal) ? own : withTitle(own, portal);
};

/**
 * Callbacks core takes from the config once, each calling the latest render's
 * function. `resolveUser` and `notifier` turn a core default off, so they stay
 * off the config when the prop is omitted.
 */
const liveCallbacks = (box: ConfigBox, { notifier, resolveUser }: UseBlokConfig): Partial<UseBlokConfig> => ({
  onThemeChange: (theme) => box.current.onThemeChange?.(theme),
  onContrastChange: (contrast) => box.current.onContrastChange?.(contrast),
  onBeforePaste: (html) => {
    const { onBeforePaste } = box.current;

    return onBeforePaste === undefined ? html : onBeforePaste(html);
  },
  onError: (error, context) => box.current.onError?.(error, context),
  onImageFailure: (report) => box.current.onImageFailure?.(report),
  ...(notifier === undefined ? {} : {
    // Core has no toast of its own here, so a dropped prop keeps the last function.
    notifier: (options: Parameters<NonNullable<UseBlokConfig['notifier']>>[0]): void => (box.notifier ?? notifier)(options),
  }),
  ...(resolveUser === undefined ? {} : {
    resolveUser: (id: string): ReturnType<NonNullable<UseBlokConfig['resolveUser']>> => box.current.resolveUser?.(id),
  }),
});

/**
 * Which handlers core needs for this config. A handler that is present changes
 * what core does, so an absent one must stay absent.
 */
const handlerPresenceOf = (config: UseBlokConfig): Record<keyof LiveHandlers, boolean> => ({
  onChange: config.onChange !== undefined,
  onSave: config.onSave !== undefined || config.onSaveWithKey !== undefined,
  onEnter: config.onEnter !== undefined,
  onSubmit: config.onSubmit !== undefined,
  onBeforeRender: config.onBeforeRender !== undefined,
  onAfterRender: config.onAfterRender !== undefined,
});

const injectPortalRegistry = (
  tools: unknown,
  registry: BlockPortalRegistry,
  portalToolboxes: Map<string, unknown>
): unknown => {
  if (tools === null || typeof tools !== 'object') {
    return tools;
  }

  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools as Record<string, unknown>)) {
    if (!isReactBlockEntry(entry) && !isReactInlineToolEntry(entry)) {
      result[name] = entry;

      continue;
    }

    const base: Record<string, unknown> =
      typeof entry === 'function' ? { class: entry } : { ...(entry as Record<string, unknown>) };

    base.config = {
      ...((base.config) ?? {}),
      [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry,
      [BLOK_TOOL_NAME_CONFIG_KEY]: name,
    };

    // Undefined = no ReactElement titles, so the static string/`toolNames.*`
    // path is left untouched.
    const toolbox = toolboxFor(base.toolbox, entry, name, registry, portalToolboxes);

    if (toolbox !== undefined) {
      base.toolbox = toolbox;
    }

    result[name] = base;
  }

  return result;
};

/**
 * React hook that manages a Blok editor instance lifecycle.
 *
 * Creates a detached holder div, instantiates Blok, and returns the instance
 * once `isReady` resolves. Handles StrictMode double-mount by deferring
 * destroy via `setTimeout(0)` and cancelling on remount.
 *
 * @param config - Blok configuration without `holder` (managed internally)
 * @param deps - Optional dependency array; when values change, the editor is recreated
 * @returns The Blok instance once ready, or null during initialization / SSR
 */
export function useBlok(configInput: UseBlokConfig, deps?: DependencyList): Blok | null {
  // App-wide defaults from the nearest <BlokProvider> are merged UNDER the
  // per-instance config (instance wins; tools registries merge). When no
  // provider is present this returns `configInput` unchanged.
  const defaults = useContext(BlokDefaultsContext);
  const config = mergeBlokDefaults(defaults, configInput);

  const [editor, setEditor] = useState<Blok | null>(null);

  // A new box is created only when deps change (useMemo compares deps).
  // StrictMode re-runs see the SAME box. Deps changes produce a NEW box.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const box = useMemo<ConfigBox>(() => ({ current: config, deps }), deps ?? []);

  box.current = config;
  box.notifier = config.notifier ?? box.notifier;

  const stateRef = useRef<EditorInstanceState>({
    editor: null,
    holder: null,
    destroyTimeout: null,
    isDestroyed: false,
    isEditorReady: false,
    box: null,
    data: undefined,
  });

  // Tracks the data the editor currently reflects — set when content is seeded
  // or rendered (the reactive `data` effect below), when the editor emits its
  // own serialized content via `onSave`, and when an IMPERATIVE call changed the
  // content out of band (the content-baseline channel registered below). The
  // `onSave` writer is what makes a controlled `onSave -> setData -> data`
  // round-trip a no-op: the echoed payload content-equals this baseline, so the
  // data effect skips the redundant render() (which would otherwise reset the
  // caret). Declared here so the `onSave` wrapper below can update it before the
  // consumer's setState re-runs the data effect. `undefined` means "nothing
  // recorded yet" — never an empty document.
  const lastRenderedDataRef = useRef(config.data);
  // Window of recently emitted `onSave` payloads. The baseline above only
  // remembers the LAST one, but a host that persists on save and refetches can
  // echo an EARLIER save after a newer one replaced the baseline (the user kept
  // typing). Such a stale echo is still the editor's own output — re-rendering
  // it would clobber the caret and the content typed since — so the data effect
  // treats a match against ANY windowed payload as a no-op.
  const echoWindowRef = useRef(createEmittedEchoWindow());
  const seededEditorRef = useRef<Blok | null>(null);
  // The `data` the live editor was actually constructed with. The seed gate in
  // the reactive-`data` effect compares the current prop against THIS (not mere
  // editor identity) so a prop that diverged from the construction value —
  // undefined-at-mount then loaded, or changed before the editor finished
  // initializing — still renders instead of being mistaken for the seed.
  const constructedDataRef = useRef(config.data);
  // The `collaboration` the live editor was CONSTRUCTED with. The key is
  // mount-fixed, so dropping it from the prop (`collaboration: on ? {...} :
  // undefined`) cannot turn a live session into a single-player editor —
  // reading the current prop instead would let that change fall through into
  // render(), which refuses under collaboration and rejects with nothing
  // surfaced anywhere.
  const constructedCollaborationRef = useRef(config.collaboration);
  const renderChainRef = useRef<Promise<void>>(Promise.resolve());
  // Editor the single collaboration warning has already been emitted for (see
  // the data effect). Keyed by the editor, not a boolean, so the editor a `deps`
  // change creates warns on its own first ignored `data` change instead of
  // inheriting the previous editor's "already warned" flag and going silent.
  const collaborationWarnedForRef = useRef<Blok | null>(null);
  // The content of the render currently queued/in-flight (distinct from
  // `lastRenderedDataRef`, which tracks the last SUCCESSFULLY rendered content).
  // Used to dedupe a re-queue of the same in-flight content without advancing the
  // success baseline — so a failed render can't strand the baseline on content
  // the editor never actually showed.
  const pendingDataRef = useRef<{ data: UseBlokConfig['data'] } | null>(null);
  const snapshotRef = useRef<ContentSnapshot | null>(null);
  // The box of the latest commit, for an old editor that still saves.
  const liveBoxRef = useRef(box);
  // The last save of an editor whose document was swapped for another one. A
  // host with one `setData` for every document hands it back as `data`, and
  // drawing it would put the old document into the new one's editor. Only the
  // first time (`seen`): asked for again later, it is a real change.
  const leftBehindRef = useRef<{ content: OutputData; seen: boolean } | null>(null);
  // The tokens and i18n the live editor has, from its constructor or a later push.
  const appliedTokensRef = useRef<Record<string, string> | undefined>(config.style?.tokens);
  const appliedI18nRef = useRef<UseBlokConfig['i18n']>(config.i18n);
  // What the live editor was last told: core keeps it, so a dropped prop must undo it.
  const hidesControlsRef = useRef(false);
  const sentOptionsRef = useRef<Set<ResettableOption>>(new Set());
  // Live block-config channel (see the sync effect below): the current editor's
  // portal registry, its construction-time wrapped tools (stable function
  // wrappers), and the last config pushed per tool name (dedupe baseline).
  const liveRegistryRef = useRef<BlockPortalRegistry | null>(null);
  const wrappedToolsRef = useRef<unknown>(undefined);
  const pushedBlockConfigsRef = useRef<Map<string, Record<string, unknown>>>(new Map());
  // Last-applied tool-level `toolbox` setting per tool name (dedupe baseline for
  // the reactive toolbox effect below). Seeded from the construction-time tools.
  const appliedToolboxRef = useRef<Map<string, unknown>>(new Map());
  // Per tool: the toolbox whose element titles live in this editor's registry.
  const portalToolboxesRef = useRef<Map<string, unknown>>(new Map());
  // Live callback channel (see the handler-presence effect below): the current
  // editor's stable per-handler wrappers (each forwards to the LATEST render's
  // prop through `box`, so their identity never changes) and the presence
  // actually installed on that editor — the dedupe baseline.
  const handlerWrappersRef = useRef<LiveHandlers | null>(null);
  const appliedHandlerPresenceRef = useRef<Record<keyof LiveHandlers, boolean>>({
    onChange: false,
    onSave: false,
    onEnter: false,
    onSubmit: false,
    onBeforeRender: false,
    onAfterRender: false,
  });

  // Main lifecycle effect
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const state = stateRef.current;

    // Cancel pending deferred destroy (StrictMode remount)
    if (state.destroyTimeout !== null) {
      clearTimeout(state.destroyTimeout);
      state.destroyTimeout = null;
    }

    // Reuse editor on StrictMode remount (same deps cycle). The construction
    // effect below only calls setEditor(blok) once `blok.isReady` resolves and
    // exportAPI() has attached the full instance API (readOnly, focus, etc.).
    // StrictMode's synchronous cleanup+remount cycle happens well before that
    // promise can settle, so publishing `state.editor` here unconditionally
    // exposed a half-constructed instance to every reactive effect (e.g. the
    // readOnly sync effect calling `.readOnly.set(...)` on an instance whose
    // API surface wasn't attached yet, throwing). Only reuse it into state
    // once it's actually known-ready — otherwise leave `editor` as-is and let
    // the still-pending `isReady.then()` from the original construction (never
    // torn down, since only its destroy was deferred) publish it for real.
    if (state.editor !== null && !state.isDestroyed && state.box === box) {
      if (state.isEditorReady) {
        setEditor(state.editor);
      }

      return (): void => {
        deferDestroy(state, setEditor, snapshotRef);
      };
    }

    // Before the destroy below: it flushes the old editor's last save.
    liveBoxRef.current = box;
    leftBehindRef.current = null;

    // Destroy leftover editor from a previous deps cycle
    if (state.editor !== null && !state.isDestroyed) {
      removeHolder(state.editor);
      removeRegistry(state.editor);
      removeContentBaseline(state.editor);
      try {
        state.editor.destroy();
      } catch {
        // destroy may throw — still clean up state
      }
      state.editor = null;
      state.holder = null;
      state.isDestroyed = true;
      state.isEditorReady = false;
      setEditor(null);
    }

    // Create detached holder
    const holder = document.createElement('div');
    state.holder = holder;
    state.isDestroyed = false;
    state.isEditorReady = false;
    state.box = box;

    // Wrap callbacks via ref so they never go stale
    const currentConfig = box.current;
    const restored = restorableContent(snapshotRef.current, box, echoWindowRef.current);

    // Kept until the restored editor is ready: hidden before that, it has
    // nothing to read and the next one is built from the same snapshot.
    if (restored === undefined) {
      snapshotRef.current = null;
    }

    // The old editor's teardown may have saved into these, so reset them here.
    // A restored editor shows what they already describe.
    if (restored === undefined) {
      echoWindowRef.current.clear();
      lastRenderedDataRef.current = currentConfig.data;
    }
    pendingDataRef.current = null;
    renderChainRef.current = Promise.resolve();
    appliedTokensRef.current = currentConfig.style?.tokens;
    appliedI18nRef.current = currentConfig.i18n;
    hidesControlsRef.current = normalizeReadOnlyConfig(currentConfig.readOnly).hideControls;
    sentOptionsRef.current = new Set(RESETTABLE_OPTIONS.filter((key) => currentConfig[key] !== undefined));

    // Per-editor portal registry for `createReactBlock` tools: injected into
    // each react-block tool's config (so the core-constructed tool can reach
    // it) and associated with the editor below (so BlokContent can mount the
    // shared portal host). Tool-config FUNCTIONS are first re-bound to stable
    // wrappers that always call the latest render's closure — so consumers
    // never need to freeze identities or recreate the editor to update them.
    const registry = createBlockPortalRegistry();
    const portalToolboxes = new Map<string, unknown>();
    const wrappedTools =
      currentConfig.tools === undefined
        ? undefined
        : bindLiveToolConfigFunctions(currentConfig.tools, () => box.current.tools);
    const liveTools = wrappedTools === undefined ? undefined : injectPortalRegistry(wrappedTools, registry, portalToolboxes);

    // Reset the live block-config channel for this editor: the sync effect below
    // reads these to push changed non-function config VALUES to mounted blocks.
    liveRegistryRef.current = registry;
    wrappedToolsRef.current = wrappedTools;
    portalToolboxesRef.current = portalToolboxes;
    pushedBlockConfigsRef.current = new Map();
    appliedToolboxRef.current = new Map(
      Object.entries((currentConfig.tools ?? {}) as Record<string, unknown>).map(([name, entry]) => [
        name,
        entry !== null && typeof entry === 'object' ? (entry as { toolbox?: unknown }).toolbox : undefined,
      ])
    );

    // Stable per-editor wrappers for the live callback config. Each forwards to
    // the LATEST render's prop through `box`, so a consumer never has to
    // freeze callback identities — and, because identity is fixed for the
    // editor's life, only PRESENCE has to be synced afterwards (below).
    const handlerWrappers: LiveHandlers = {
      onChange: (...args: Parameters<NonNullable<UseBlokConfig['onChange']>>): void => {
        box.current.onChange?.(...args);
      },
      onSave: (...args: Parameters<NonNullable<UseBlokConfig['onSave']>>): void => {
        const [data] = args;

        // Record the editor's own serialized output as the rendered baseline so a
        // controlled consumer echoing it straight back into `data` is a no-op —
        // no redundant render(), no caret reset, no round-trip recursion.
        // An async save can land after `deps` built the next editor, whose
        // content it does not describe.
        if (state.editor === blok) {
          lastRenderedDataRef.current = data;
          echoWindowRef.current.record(data);
        }
        if (swapsDocument(box, liveBoxRef.current)) {
          leftBehindRef.current = { content: data, seen: false };
        }
        // A throwing onSave must not cost the other handler its save.
        try {
          box.current.onSave?.(...args);
        } finally {
          box.current.onSaveWithKey?.({ data, recreateKey: box.deps });
        }
      },
      // Forward the return value: it is the "handled" signal the core acts on.
      onEnter: (...args: Parameters<NonNullable<UseBlokConfig['onEnter']>>): boolean | void =>
        box.current.onEnter?.(...args),
      onSubmit: (...args: Parameters<NonNullable<UseBlokConfig['onSubmit']>>): void => {
        box.current.onSubmit?.(...args);
      },
      onBeforeRender: (
        ...args: Parameters<NonNullable<UseBlokConfig['onBeforeRender']>>
      ): ReturnType<NonNullable<UseBlokConfig['onBeforeRender']>> =>
        box.current.onBeforeRender?.(...args) ?? args[0],
      onAfterRender: (...args: Parameters<NonNullable<UseBlokConfig['onAfterRender']>>): void => {
        box.current.onAfterRender?.(...args);
      },
    };

    handlerWrappersRef.current = handlerWrappers;

    // Handler PRESENCE is load-bearing in core — an `onSubmit` turns Enter into
    // serialize-and-submit, an `onSave` arms the change pipeline — so an absent
    // prop must leave the key absent. Attach only the wrappers whose prop the
    // consumer actually passed, and record what was installed so the effect
    // below can push later presence flips instead of recreating the editor.
    const handlerPresence = handlerPresenceOf(currentConfig);

    appliedHandlerPresenceRef.current = handlerPresence;

    // Always every wrapper: core captures them once, and no channel pushes a later presence flip.
    // A falsy pageTitle stays as-is, since any object switches the title on.
    const livePageTitle = currentConfig.pageTitle
      ? {
          ...(typeof currentConfig.pageTitle === 'object' ? currentConfig.pageTitle : {}),
          onChange: (...args: Parameters<NonNullable<TitleConfig['onChange']>>): void => {
            const latest = box.current.pageTitle;

            if (latest !== null && typeof latest === 'object') {
              latest.onChange?.(...args);
            }
          },
          onIconChange: (...args: Parameters<NonNullable<TitleConfig['onIconChange']>>): void => {
            const latest = box.current.pageTitle;

            if (latest !== null && typeof latest === 'object') {
              latest.onIconChange?.(...args);
            }
          },
          onCoverChange: (...args: Parameters<NonNullable<TitleConfig['onCoverChange']>>): void => {
            const latest = box.current.pageTitle;

            if (latest !== null && typeof latest === 'object') {
              latest.onCoverChange?.(...args);
            }
          },
        }
      : undefined;

    // Core does not know this key: its save comes through onSave.
    const { onSaveWithKey: _onSaveWithKey, ...coreConfig } = currentConfig;
    const blokConfig = {
      ...coreConfig,
      ...liveCallbacks(box, currentConfig),
      ...(restored === undefined ? {} : { data: restored }),
      ...(livePageTitle === undefined ? {} : { pageTitle: livePageTitle }),
      ...(liveTools === undefined ? {} : { tools: liveTools as UseBlokConfig['tools'] }),
      holder,
      onReady: (...args: Parameters<NonNullable<UseBlokConfig['onReady']>>): void => {
        box.current.onReady?.(...args);
      },
      ...(handlerPresence.onChange ? { onChange: handlerWrappers.onChange } : {}),
      ...(handlerPresence.onSave ? { onSave: handlerWrappers.onSave } : {}),
      ...(handlerPresence.onEnter ? { onEnter: handlerWrappers.onEnter } : {}),
      ...(handlerPresence.onSubmit ? { onSubmit: handlerWrappers.onSubmit } : {}),
      ...(handlerPresence.onBeforeRender ? { onBeforeRender: handlerWrappers.onBeforeRender } : {}),
      ...(handlerPresence.onAfterRender ? { onAfterRender: handlerWrappers.onAfterRender } : {}),
    };

    const blok = new BlokRuntime(blokConfig);
    state.editor = blok;
    // Remember what this editor was seeded with so the reactive-`data` effect can
    // tell a genuine post-construction change from the construction value itself.
    constructedDataRef.current = currentConfig.data;
    state.data = currentConfig.data;
    constructedCollaborationRef.current = currentConfig.collaboration;
    setHolder(blok, holder);
    setRegistry(blok, registry);
    // Imperative-content channel: `useBlokHandle().clear()` / `.render()` change
    // the content OUT OF BAND of the reactive `data` effect below. They report
    // the new content here so the dedupe baseline and the emitted-echo window
    // (both read by that effect) describe the editor as it actually is —
    // otherwise restoring a document the editor itself emitted is dismissed as
    // an echo and never rendered.
    setContentBaseline(blok, {
      markRendered: (content): void => {
        echoWindowRef.current.clear();
        lastRenderedDataRef.current = content;
        pendingDataRef.current = null;
      },
    });

    void blok.isReady
      .then(() => {
        if (state.editor === blok && !state.isDestroyed) {
          state.isEditorReady = true;
          snapshotRef.current = null;
          setEditor(blok);
        }
      })
      .catch(() => {
        if (state.editor === blok && !state.isDestroyed) {
          removeHolder(blok);
          removeRegistry(blok);
          removeContentBaseline(blok);
          try {
            blok.destroy();
          } catch {
            // destroy may also throw — still clean up state
          }
          state.editor = null;
          state.holder = null;
          state.isDestroyed = true;
          state.isEditorReady = false;
          setEditor(null);
        }
      });

    return (): void => {
      deferDestroy(state, setEditor, snapshotRef);
    };
  }, [box]);

  // Live tool-config VALUES for react blocks and inline tools. Function slots are already live
  // via the stable wrappers, but non-function values (permissions, URLs,
  // locale…) were snapshotted at construction — which forced consumers to put
  // them in `deps` and recreate the whole editor to change them. Instead, this
  // effect runs on every render, rebuilds each react-block tool's
  // component-facing config from the LATEST render's values (keeping wrapper
  // identities for functions), and pushes it through the portal registry when
  // it genuinely changed — mounted blocks re-render in place, future blocks
  // start from the latest config.
  useEffect(() => {
    const registry = liveRegistryRef.current;
    const state = stateRef.current;

    if (registry === null || state.editor === null || state.isDestroyed) {
      return;
    }

    const latestTools = box.current.tools as Record<string, unknown> | undefined;

    if (latestTools === null || typeof latestTools !== 'object') {
      return;
    }

    const wrappedTools = wrappedToolsRef.current as Record<string, unknown> | undefined;

    for (const [name, entry] of Object.entries(latestTools)) {
      if (!isReactBlockEntry(entry) && !isReactInlineToolEntry(entry)) {
        continue;
      }

      const candidate = buildLiveBlockConfig(toolConfigOf(wrappedTools?.[name]), toolConfigOf(entry));
      const pushed = pushedBlockConfigsRef.current.get(name);

      if (pushed !== undefined && equalsLiveConfig(candidate, pushed)) {
        continue;
      }

      const frozen = Object.freeze(candidate);

      pushedBlockConfigsRef.current.set(name, frozen);
      registry.setToolConfig(name, frozen);
    }
  });

  // Live tool-level `toolbox` setting. Toolbox membership was construction-only,
  // which forced permission-style gating (`toolbox: false` for users who may not
  // insert a tool) into `deps` — recreating the whole editor on a permission
  // flip. Instead, diff each tool's `toolbox` setting against the last applied
  // value on every render and push genuine changes through the runtime
  // `tools.update` API (which reaches the live adapter and rebuilds the Toolbox
  // UI). Applies only once the editor is ready — module APIs attach at isReady —
  // and the ready transition re-renders, so a change made earlier is not lost.
  useEffect(() => {
    const state = stateRef.current;

    if (state.editor === null || state.isDestroyed || !state.isEditorReady) {
      return;
    }

    const latestTools = box.current.tools as Record<string, unknown> | undefined;

    if (latestTools === null || typeof latestTools !== 'object') {
      return;
    }

    for (const [name, entry] of Object.entries(latestTools)) {
      // Only tools the editor was constructed with can be updated at runtime.
      if (!appliedToolboxRef.current.has(name)) {
        continue;
      }

      const latest =
        entry !== null && typeof entry === 'object' ? (entry as { toolbox?: unknown }).toolbox : undefined;
      const applied = appliedToolboxRef.current.get(name);

      if (deepEqual(latest, applied)) {
        continue;
      }

      appliedToolboxRef.current.set(name, latest);
      (state.editor as unknown as {
        tools?: { update: (toolName: string, config: Record<string, unknown>) => void };
      }).tools?.update(name, {
        toolbox: toolboxFor(latest, entry, name, liveRegistryRef.current, portalToolboxesRef.current),
      });
    }
  });

  // Reactive: onChange
  // Reactive: onSave
  // Reactive: onEnter
  // Reactive: onSubmit
  // Reactive: onBeforeRender
  // Reactive: onAfterRender
  //
  // Callback PRESENCE was frozen at construction, and in core the presence of a
  // handler IS the semantics: an `onSubmit` makes Enter serialize-and-submit
  // instead of splitting the block, an `onSave` arms the whole change-observation
  // pipeline. A host whose "Enter sends" toggle (or `onSave` subscription) lives
  // in React state therefore had to bump `deps` and destroy/rebuild the editor,
  // losing caret and undo history. Instead, diff each handler's presence against
  // what is installed and push genuine flips through the runtime `handlers.set`
  // API — passing `undefined` for a prop that disappeared, which is what makes
  // the change reversible rather than a one-way latch. Identity never changes
  // (the wrappers forward through `box`), so only presence is diffed.
  // Applies once the editor is ready — module APIs attach at isReady — and the
  // ready transition re-renders, so a flip made earlier is not lost.
  useEffect(() => {
    const state = stateRef.current;
    const wrappers = handlerWrappersRef.current;

    if (state.editor === null || state.isDestroyed || !state.isEditorReady || wrappers === null) {
      return;
    }

    const latest = handlerPresenceOf(box.current);
    const applied = appliedHandlerPresenceRef.current;
    const diff: LiveHandlers = {};
    const changed: { value: boolean } = { value: false };

    const sync = <K extends keyof LiveHandlers>(key: K, write: (value: LiveHandlers[K]) => void): void => {
      const present = latest[key];

      if (present === applied[key]) {
        return;
      }

      applied[key] = present;
      changed.value = true;
      write(present ? wrappers[key] : undefined);
    };

    sync('onChange', (value) => {
      diff.onChange = value;
    });
    sync('onSave', (value) => {
      diff.onSave = value;
    });
    sync('onEnter', (value) => {
      diff.onEnter = value;
    });
    sync('onSubmit', (value) => {
      diff.onSubmit = value;
    });
    sync('onBeforeRender', (value) => {
      diff.onBeforeRender = value;
    });
    sync('onAfterRender', (value) => {
      diff.onAfterRender = value;
    });

    if (changed.value) {
      state.editor.handlers.set(diff);
    }
  });

  // Reactive: readOnly (object form normalized so the effect deps are stable booleans).
  // The object form additionally syncs `hideControls` through the options
  // parameter of `readOnly.set`. A plain boolean passes no options, unless the
  // controls are hidden: core keeps the last `hideControls` it got.
  const readOnlyIsObjectForm = typeof config.readOnly === 'object' && config.readOnly !== null;
  const { enabled: readOnlyEnabled, hideControls: readOnlyHideControls } = normalizeReadOnlyConfig(config.readOnly);
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }

    const passesOptions = readOnlyIsObjectForm || hidesControlsRef.current;

    hidesControlsRef.current = readOnlyHideControls;

    insideReactEffect(() => {
      if (passesOptions) {
        void editor.readOnly.set(readOnlyEnabled, { hideControls: readOnlyHideControls });
      } else {
        void editor.readOnly.set(readOnlyEnabled);
      }
    });
  }, [editor, readOnlyEnabled, readOnlyHideControls, readOnlyIsObjectForm]);

  // Reactive: hideToolbar — `toolbar.setHidden` writes `config.hideToolbar`
  // (read live by the toolbar's open guards) AND toggles the wrapper's
  // toolbar-hidden attribute (the CSS hook that collapses the gutter), so a
  // prop flip takes effect in place.
  const { hideToolbar } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'hideToolbar', hideToolbar);

    if (next !== undefined) {
      editor.toolbar.setHidden(next);
    }
  }, [editor, hideToolbar]);

  // Reactive: toolbarPosition — `toolbar.setPosition` writes
  // `config.toolbarPosition` (read live by the layout paths CSS cannot mirror)
  // AND re-stamps the wrapper's toolbar-position attribute (the CSS hook that
  // swaps the gutter and the actions bar), so a prop flip moves the controls in
  // place.
  const { toolbarPosition } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'toolbarPosition', toolbarPosition);

    if (next !== undefined) {
      editor.toolbar.setPosition(next);
    }
  }, [editor, toolbarPosition]);

  // Reactive: inlineToolbar — `tools.setInlineToolbar` re-assigns every block
  // tool's inline set and invalidates sanitize caches, so the change lands on
  // the next selection without a re-render. The dep is a content serialization
  // (boolean | string[]) so a re-created array literal with the same entries
  // does not re-fire the setter.
  const { inlineToolbar } = config;
  const inlineToolbarKey = inlineToolbar === undefined ? undefined : JSON.stringify(inlineToolbar);
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'inlineToolbar', inlineToolbar);

    if (next !== undefined) {
      editor.tools.setInlineToolbar(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inlineToolbar is deliberately depped by CONTENT (inlineToolbarKey) so a re-created array literal with the same entries does not thrash the setter
  }, [editor, inlineToolbarKey]);

  // Reactive: autofocus
  const { autofocus } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor) || !autofocus) {
      return;
    }
    editor.focus();
  }, [editor, autofocus]);

  // Reactive: theme
  const { theme } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'theme', theme);

    if (next !== undefined) {
      editor.theme.set(next);
    }
  }, [editor, theme]);

  // Reactive: contrast
  const { contrast } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'contrast', contrast);

    if (next !== undefined) {
      editor.contrast.set(next);
    }
  }, [editor, contrast]);

  // Reactive: width
  const { width } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const next = valueToSend(sentOptionsRef.current, 'width', width);

    if (next !== undefined) {
      editor.width.set(next);
    }
  }, [editor, width]);

  // Reactive: style.tokens
  //
  // Theme tokens were construction-only, so a host with a live light/dark
  // toggle had to bump `deps` (destroying the editor, losing caret/history) or
  // hand-write the global stylesheet Blok already injects. Push genuine changes
  // through the runtime `tokens` API instead, deep-equal–deduped because
  // `tokens` is almost always a fresh object literal each render.
  const styleTokens = config.style?.tokens;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }

    if (deepEqual(styleTokens, appliedTokensRef.current)) {
      return;
    }

    appliedTokensRef.current = styleTokens;
    editor.tokens.set(styleTokens ?? {});
  }, [editor, styleTokens]);

  // Reactive: i18n
  //
  // `config.i18n` was read once during the editor's boot and never again, so a
  // host driving a language switcher from React state had no correct option:
  // accept a permanently stale UI, or bump `deps` and destroy the editor
  // mid-typing. Push genuine changes through the runtime `i18n.update` API
  // instead, deep-equal–deduped because `i18n` is almost always a fresh object
  // literal each render (a `useMemo`d message map re-created on locale change
  // is the whole point of the prop).
  //
  // `defaultLocale` is deliberately not forwarded: it only decides the
  // fallback while resolving the INITIAL locale, so it is inert after mount.
  const { i18n } = config;
  useEffect(() => {
    const previous = appliedI18nRef.current;

    if (editor === null || !drives(stateRef.current, editor) || (i18n === undefined && previous?.direction === undefined)) {
      return;
    }

    if (deepEqual(i18n, previous)) {
      return;
    }

    appliedI18nRef.current = i18n;

    const { locale, messages, direction } = i18n ?? {};
    // A dropped direction must be cleared, or the editor keeps the old one.
    const nextDirection = direction ?? (previous?.direction === undefined ? undefined : null);

    void editor.i18n.update({
      ...(locale === undefined ? {} : { locale }),
      ...(messages === undefined ? {} : { messages }),
      ...(nextDirection === undefined ? {} : { direction: nextDirection }),
    });
  }, [editor, i18n]);

  // Reactive: placeholder
  const { placeholder } = config;
  useEffect(() => {
    if (editor === null || !drives(stateRef.current, editor)) {
      return;
    }
    const wasSent = sentOptionsRef.current.has('placeholder');
    const next = valueToSend(sentOptionsRef.current, 'placeholder', placeholder);

    // `undefined` is a value here: it brings the default hint back.
    if (next !== undefined || wasSent) {
      editor.placeholder.set(next);
    }
  }, [editor, placeholder]);

  // Reactive: data (controlled content)
  //
  // `data` seeds the editor at construction. Afterwards, changing the prop to
  // new *content* re-renders the editor via the public render() API — no
  // recreation. Updates are content-deduped against the editor's current
  // baseline (`lastRenderedDataRef`, declared above and also updated by the
  // `onSave` wrapper and the imperative content-baseline channel) so a new
  // reference with the same content — including the editor's own serialized
  // output echoed back, however the host reshaped it in transit — is a no-op and
  // won't clobber the caret. Renders are serialized so rapid changes can't overlap.
  const { data } = config;
  useEffect(() => {
    if (editor === null) {
      return;
    }

    // The lifecycle effect runs BEFORE this one, so a commit that changes `deps`
    // AND `data` together has already swapped `state.editor` to the freshly
    // constructed instance (and may have destroyed the old one) by the time this
    // effect fires with the PREVIOUS render's `editor` closure. Rendering through
    // that stale handle would target a destroyed editor — and the new instance is
    // already seeded with the new `data` at construction. Skip unless this closure
    // still owns the live editor, mirroring the isReady guard above.
    if (!drives(stateRef.current, editor)) {
      return;
    }

    // First time observing this editor. When the prop still matches what it was
    // constructed with, there is nothing to render. When it has diverged
    // (undefined-at-mount then loaded, or changed before the editor finished
    // initializing), fall through and render so the editor reflects the prop.
    // Marked even while `data` is undefined: a later first document is a change,
    // and the payloads saved until then still count as echoes.
    const isFirstLook = seededEditorRef.current !== editor;

    seededEditorRef.current = editor;
    stateRef.current.data = data;

    if (data === undefined || (isFirstLook && deepEqual(data, constructedDataRef.current))) {
      return;
    }

    const leftBehind = leftBehindRef.current;

    if (leftBehind !== null && equalsOutputData(data, leftBehind.content)) {
      leftBehind.seen = true;

      return;
    }

    if (leftBehind?.seen === true) {
      leftBehindRef.current = null;
    }

    // Skip when the editor already reflects this content (last SUCCESSFUL render)
    // OR a render of the same content is already queued/in-flight — re-rendering
    // identical content would needlessly reset the caret.
    //
    // Compared with the SAME structural lens the echo window uses
    // (`equalsOutputData`, not a raw deep-equal): a host that persists the
    // editor's own document and hands back a stripped copy — fresh `time`,
    // dropped ids, no `lastEditedAt` stamp — is still echoing content the editor
    // already shows. `undefined` means "nothing recorded yet", which is NOT an
    // empty document, so it must never match.
    const inFlight = pendingDataRef.current;

    // While a render is in flight the editor is about to show THAT content, so
    // neither the last baseline nor a saved payload says what it reflects.
    if (inFlight !== null) {
      if (equalsOutputData(data, inFlight.data)) {
        return;
      }
    } else {
      const baseline = lastRenderedDataRef.current;

      // The echo window: content the editor itself emitted via `onSave`
      // recently, arriving back reshaped (fresh envelope, stripped ids) and/or
      // late — after a newer save already replaced the baseline.
      if ((baseline !== undefined && equalsOutputData(data, baseline)) || echoWindowRef.current.matches(data)) {
        return;
      }
    }

    // Under collaboration the document belongs to the sync service, and render()
    // refuses a wholesale replace — so don't attempt one. The prop's premise
    // ("this value IS the document") does not hold here. Decided against the
    // MOUNTED config, never the current prop: `collaboration` is mount-fixed,
    // so a host that drops the key is still driving a collaboration session and
    // deserves the warning rather than a silently rejected render.
    const mountedCollaboration = constructedCollaborationRef.current;

    if (mountedCollaboration !== undefined) {
      if (collaborationWarnedForRef.current !== editor) {
        collaborationWarnedForRef.current = editor;
        console.warn(collaborationDataIgnoredMessage(mountedCollaboration.doc));
      }

      return;
    }

    // Genuinely external content takes over: earlier emitted payloads are moot,
    // and keeping them could wrongly no-op a later deliberate revert to one.
    echoWindowRef.current.clear();
    leftBehindRef.current = null;

    // Mark the content in-flight, but DON'T advance the success baseline until the
    // render actually resolves. A failed render leaves the editor on its last
    // successful content, so the baseline must keep pointing there — otherwise a
    // run of consecutive failures (e.g. successive malformed `data`) would strand
    // the baseline on a never-rendered payload and wrongly dedupe a later retry.
    const pending = { data };

    pendingDataRef.current = pending;
    renderChainRef.current = renderChainRef.current
      .catch(() => undefined)
      // `data` may be null here (a controlled "clear to empty"); render() throws
      // on null, so normalize null → { blocks: [] } at the boundary.
      // A render queued behind a slow one may run after this editor was
      // destroyed or replaced; it must not reach the dead editor.
      .then(async () => {
        if (!drives(stateRef.current, editor)) {
          return false;
        }
        await editor.render(toRenderableData(data));

        return drives(stateRef.current, editor);
      })
      .then(
        (rendered) => {
          if (rendered) {
            lastRenderedDataRef.current = data;
          }
        },
        (error: unknown) => {
          // render failed: keep the last successful baseline so a later identical
          // or corrected `data` re-renders instead of being deduped. Owning the
          // rejection here also keeps it off the unhandled-rejection path.
          if (drives(stateRef.current, editor)) {
            console.error('[Blok] Rendering `data` failed.', error);
          }
        }
      )
      .then(() => {
        // Clear the in-flight marker once settled, unless a newer render has since
        // claimed it (then that newer render owns the clear).
        if (pendingDataRef.current === pending) {
          pendingDataRef.current = null;
        }
      });
  }, [editor, data]);

  return editor;
}

/**
 * The whole document, read synchronously from an editor about to be destroyed.
 * Undefined when it cannot be read at once (a tool saves asynchronously).
 */
const readBeforeDestroy = (editor: Blok): OutputData | undefined => {
  const { module } = editor as unknown as {
    module?: { saver?: { saveSyncBeforeTeardown?: () => OutputData | undefined } };
  };

  return module?.saver?.saveSyncBeforeTeardown?.();
};

/**
 * What to build an editor from when React destroyed the last one without
 * `deps` changing: `<Activity>` runs effect cleanups when it hides. Undefined
 * when `data` changed meanwhile, unless to a payload that editor saved itself.
 */
const restorableContent = (
  snapshot: ContentSnapshot | null,
  box: ConfigBox,
  echoes: ReturnType<typeof createEmittedEchoWindow>
): OutputData | undefined => {
  if (snapshot === null || snapshot.box !== box) {
    return undefined;
  }

  return deepEqual(box.current.data, snapshot.data) || echoes.matches(box.current.data) ? snapshot.content : undefined;
};

const takeSnapshot = (state: EditorInstanceState): ContentSnapshot | null => {
  const { editor, box, data } = state;

  // A document kept elsewhere is loaded from there again, and a container that
  // left the page is a real unmount: reading a long document would be wasted.
  if (
    editor === null || box === null ||
    box.current.collaboration !== undefined || box.current.persistence !== undefined ||
    getContainer(editor)?.isConnected === false
  ) {
    return null;
  }

  const content = readBeforeDestroy(editor);

  return content === undefined ? null : { box, data, content };
};

function deferDestroy(
  state: EditorInstanceState,
  setEditorState: React.Dispatch<React.SetStateAction<Blok | null>>,
  snapshotRef: React.RefObject<ContentSnapshot | null>
): void {
  /* eslint-disable no-param-reassign -- intentional mutation of shared state ref */
  state.destroyTimeout = setTimeout(() => {
    if (state.editor !== null) {
      if (state.isEditorReady) {
        snapshotRef.current = takeSnapshot(state);
      }
      removeHolder(state.editor);
      removeRegistry(state.editor);
      removeContentBaseline(state.editor);
      try {
        state.editor.destroy();
      } catch {
        // destroy may throw — still clean up state
      }
      state.editor = null;
      state.holder = null;
      state.isDestroyed = true;
      state.isEditorReady = false;
      state.destroyTimeout = null;
      setEditorState(null);
    }
  }, 0);
  /* eslint-enable no-param-reassign */
}
