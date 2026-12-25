import {
  getCurrentInstance,
  inject,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  toRaw,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import { Blok as BlokRuntime } from '@bloklabs/core';
import { setContentBaseline, removeContentBaseline } from './content-baseline-map';
import { setHolder, removeHolder } from './holder-map';
import {
  createEmittedEchoWindow,
  deepEqual,
  equalsOutputData,
  normalizeReadOnlyConfig,
  toRenderableData,
} from '@bloklabs/core/adapters';
import { BLOK_DEFAULT_CONFIG, mergeBlokDefaults } from './provide-blok';
import { createBlockPortalRegistry } from './block-portal-registry';
import { setRegistry, removeRegistry } from './registry-map';
import { reportError } from './report-error';
import { takeSnapshot } from './snapshot';
import { createLiveTools, trackTools, type LiveTools } from './tool-bridge';
import type { Blok, BlokConfig, LiveHandlers, LooseOutputData, OutputData, TitleConfig } from '@/types';
import type { UseBlokConfig } from './types';

/** Presence map for the live callback config (see the handler watcher below). */
type HandlerPresence = Record<keyof LiveHandlers, boolean>;

/**
 * Which live callbacks the config currently carries. PRESENCE is load-bearing
 * in core — an `onSubmit` turns Enter into serialize-and-submit, an `onSave`
 * arms the change-observation pipeline — so it is tracked separately from the
 * callbacks themselves (whose identity the adapter keeps stable).
 * @param config - the merged per-render config
 * @returns one boolean per live handler key
 */
const readHandlerPresence = (config: UseBlokConfig): HandlerPresence => ({
  onChange: config.onChange !== undefined,
  onSave: config.onSave !== undefined || config.onSaveWithKey !== undefined,
  onEnter: config.onEnter !== undefined,
  onSubmit: config.onSubmit !== undefined,
  onBeforeRender: config.onBeforeRender !== undefined,
  onAfterRender: config.onAfterRender !== undefined,
});

/**
 * Callbacks core reads from its config on each use, with no way to replace them
 * later. An `OPT_IN` one turns a core default off just by being set, so those are
 * passed only when the host gave one at creation.
 */
const ALWAYS_PASSED_CALLBACKS = ['onBeforePaste', 'onError', 'onImageFailure', 'onThemeChange', 'onContrastChange'] as const satisfies readonly (keyof UseBlokConfig)[];
const OPT_IN_CALLBACKS = ['resolveUser', 'notifier'] as const satisfies readonly (keyof UseBlokConfig)[];

type FixedCallbacks = Required<
  Pick<UseBlokConfig, (typeof ALWAYS_PASSED_CALLBACKS)[number] | (typeof OPT_IN_CALLBACKS)[number]>
>;

/** What core uses for an option that has no value. */
const CORE_DEFAULTS = {
  hideToolbar: false,
  toolbarPosition: 'left',
  inlineToolbar: true,
  theme: 'auto',
  contrast: 'auto',
  width: 'narrow',
} as const satisfies Partial<UseBlokConfig>;

type ResettableOption = keyof typeof CORE_DEFAULTS;

const RESETTABLE_OPTIONS = Object.keys(CORE_DEFAULTS) as ResettableOption[];

/**
 * One editor's link to the host. Destroying an editor delivers its last save
 * after the props already describe the next document, so each editor keeps the
 * config it belongs to.
 */
interface EditorSession {
  /** The `recreateKey` this editor was built for. */
  readonly key: unknown;
  /** The last config read while `recreateKey` still had that value. */
  config: UseBlokConfig;
  /** The config its callbacks go to: the newest one, or `config` once `recreateKey` moved on. */
  latestConfig(): UseBlokConfig;
  handlers: Required<LiveHandlers>;
  /** Which live callbacks the editor has now. */
  presence: HandlerPresence;
  /** The last `hideControls` it got: core keeps it until told otherwise. */
  hidesControls: boolean;
  /** The options that have a value now, so taking one away has to undo it. */
  readonly sentOptions: Set<ResettableOption>;
  /** Its `tools`, kept in step with the host. */
  tools: LiveTools | null;
}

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
 * Composable that manages a Blok editor instance lifecycle.
 *
 * Creates a detached holder div, instantiates Blok with a plain (de-proxied)
 * config, and exposes the instance through the returned ref once `isReady`
 * resolves. Destroys the editor on unmount. The instance is published only when
 * the resolving editor is still the current one (identity guard), so a late
 * `isReady` from a superseded editor never leaks.
 *
 * @param config - reactive config source (ref/getter) without `holder`
 * @returns a ref to the live Blok instance, or null before ready / after destroy
 */
export function useBlok(
  config: MaybeRefOrGetter<UseBlokConfig>,
  recreateKey?: MaybeRefOrGetter<unknown>
): Ref<Blok | null> {
  // shallowRef (not ref): the live Blok instance must be stored as-is. A deep
  // ref would wrap core in a reactive proxy, breaking its identity checks and
  // handing consumers a proxy instead of the real editor.
  const editor = shallowRef<Blok | null>(null);

  // App-wide defaults from the nearest `provideBlok()`, injected once (the Vue
  // analog of React's `useContext(BlokDefaultsContext)`). Merged UNDER the
  // per-instance config so the escape-hatch path (`useBlok` + `BlokContent`)
  // honors them exactly like `<BlokEditor>`. `inject` must run synchronously in
  // `setup`, hence at the top of the composable.
  const defaults = inject(BLOK_DEFAULT_CONFIG, {});
  const host = getCurrentInstance();

  /** Per-instance config with `provideBlok` defaults merged under it (instance wins). */
  const mergedConfig = (): UseBlokConfig => mergeBlokDefaults(defaults, toValue(config));

  // Mutable adapter state (held in one object to avoid `let` reassignment):
  // - `session` belongs to `current`, see EditorSession.
  // - `current` is the editor that should own the holder/ref; it guards async
  //   isReady resolution against a stale editor (e.g. after a recreate).
  // - `lastRenderedData` is the content the editor currently reflects, updated
  //   when `data` is seeded/rendered AND when the editor emits its own serialized
  //   output via the `onSave` wrapper — so a controlled `update:data -> data`
  //   echo content-equals this baseline and is deduped to a no-op (no caret
  //   reset). `undefined` means "nothing recorded yet" — never an empty document.
  //   All recorded documents are snapshots: the host can edit its own in place.
  const state: {
    current: Blok | null;
    session: EditorSession | null;
    holder: HTMLDivElement | null;
    lastRenderedData: OutputData | LooseOutputData | null | undefined;
    // Content of the render currently queued/in-flight — distinct from
    // `lastRenderedData`, which is the last SUCCESSFULLY rendered content.
    // Dedupes a re-queue of the same in-flight content without advancing the
    // success baseline, so a failed render cannot strand the baseline on
    // content the editor never showed.
    pendingData: OutputData | LooseOutputData | null | undefined;
    seededEditor: Blok | null;
    renderChain: Promise<void>;
    // Editor the single collaboration warning has already been emitted for.
    // Keyed by the editor, not a boolean, so the editor a `recreateKey` bump
    // creates warns on its own first ignored `data` change instead of
    // inheriting the previous editor's "already warned" flag and going silent.
    collaborationWarnedFor: Blok | null;
    // The `collaboration` the live editor was CONSTRUCTED with. The key is
    // mount-fixed, so dropping it from the config (`collaboration: on ? {...} :
    // undefined`) cannot turn a live session into a single-player editor —
    // reading the current config instead would let that change fall through
    // into render(), which refuses under collaboration and rejects with
    // nothing surfaced anywhere.
    constructedCollaboration: UseBlokConfig['collaboration'];
    // The `data` the live editor was built with. The seed check compares
    // against it, so data that changed before `isReady` still renders.
    constructedData: UseBlokConfig['data'];
    // False until onMounted built the first editor.
    started: boolean;
  } = {
    current: null,
    session: null,
    holder: null,
    lastRenderedData: undefined,
    pendingData: undefined,
    seededEditor: null,
    renderChain: Promise.resolve(),
    collaborationWarnedFor: null,
    constructedCollaboration: undefined,
    constructedData: undefined,
    started: false,
  };

  // What the live editor has now, so that only real changes are pushed.
  const appliedTokens: { value: Record<string, string> | undefined } = { value: undefined };
  const appliedI18n: { value: BlokConfig['i18n'] | undefined } = { value: undefined };

  // Window of recently emitted `onSave` payloads. `state.lastRenderedData`
  // remembers only the LAST one, but a host that persists on save and refetches
  // can echo an EARLIER save back after a newer one already replaced the
  // baseline (the user kept typing). That stale echo is still the editor's own
  // output, and rendering it is a whole-document replace — it would drop every
  // character typed between the two saves and hand the rewound document to the
  // next save, making the loss permanent in the host's store.
  const emittedEcho = createEmittedEchoWindow();

  const readRecreateKey = (): unknown => toValue(recreateKey);

  /**
   * Stable wrappers for the live callback config. Each forwards to the LATEST
   * config through `latestConfig()`, so callback identity never goes stale and
   * only PRESENCE has to be synced after mount (the watcher below).
   */
  const createHandlers = (session: () => EditorSession): Required<LiveHandlers> => ({
    onChange: (...args: Parameters<NonNullable<UseBlokConfig['onChange']>>): void => {
      session().latestConfig().onChange?.(...args);
    },
    onSave: (...args: Parameters<NonNullable<UseBlokConfig['onSave']>>): void => {
      const [data] = args;

      // Record the editor's own serialized output as the dedup baseline BEFORE
      // notifying the consumer, so a controlled `update:data -> data` echo
      // content-equals it and never re-renders. A replaced editor's late save
      // says nothing about what the current one shows.
      if (state.session === session()) {
        const emitted = takeSnapshot(data);

        state.lastRenderedData = emitted;
        emittedEcho.record(emitted);
      }

      const latest = session().latestConfig();

      // A throwing onSave must not cost the other handler its save.
      try {
        latest.onSave?.(...args);
      } finally {
        latest.onSaveWithKey?.({ data, recreateKey: session().key });
      }
    },
    // Forward the return value: it is the "handled" signal the core acts on.
    onEnter: (...args: Parameters<NonNullable<UseBlokConfig['onEnter']>>): boolean | void =>
      session().latestConfig().onEnter?.(...args),
    onSubmit: (...args: Parameters<NonNullable<UseBlokConfig['onSubmit']>>): void => {
      session().latestConfig().onSubmit?.(...args);
    },
    onBeforeRender: (
      ...args: Parameters<NonNullable<UseBlokConfig['onBeforeRender']>>
    ): ReturnType<NonNullable<UseBlokConfig['onBeforeRender']>> =>
      session().latestConfig().onBeforeRender?.(...args) ?? args[0],
    onAfterRender: (...args: Parameters<NonNullable<UseBlokConfig['onAfterRender']>>): void => {
      session().latestConfig().onAfterRender?.(...args);
    },
  });

  /**
   * Wrappers for the callbacks core cannot swap. A callback the host took away
   * after mount answers as if it was never there. Not `notifier`: core shows
   * nothing itself once it has one, so the one from creation stays in charge.
   * @param session - the editor's session
   * @param builtNotifier - the `notifier` the editor is built with
   */
  const createFixedCallbacks = (session: EditorSession, builtNotifier: UseBlokConfig['notifier']): FixedCallbacks => ({
    onBeforePaste: (html) => {
      const { onBeforePaste } = session.latestConfig();

      return onBeforePaste === undefined ? html : onBeforePaste(html);
    },
    onError: (...args) => {
      session.latestConfig().onError?.(...args);
    },
    onImageFailure: (...args) => session.latestConfig().onImageFailure?.(...args),
    resolveUser: (id) => session.latestConfig().resolveUser?.(id),
    notifier: (options) => {
      (session.latestConfig().notifier ?? builtNotifier)?.(options);
    },
    onThemeChange: (...args) => {
      session.latestConfig().onThemeChange?.(...args);
    },
    onContrastChange: (...args) => {
      session.latestConfig().onContrastChange?.(...args);
    },
  });

  const createSession = (): EditorSession => {
    const config = { ...mergedConfig() };
    const session: EditorSession = {
      key: readRecreateKey(),
      config,
      latestConfig: () => {
        if (Object.is(readRecreateKey(), session.key)) {
          session.config = { ...mergedConfig() };
        }

        return session.config;
      },
      handlers: createHandlers(() => session),
      presence: readHandlerPresence(config),
      hidesControls: normalizeReadOnlyConfig(config.readOnly).hideControls,
      sentOptions: new Set(RESETTABLE_OPTIONS.filter((key) => config[key] !== undefined)),
      tools: null,
    };

    return session;
  };

  /**
   * Snapshot the reactive config into a plain object for core. `toRaw` unwraps
   * the config and its `data` so no Vue reactive proxy reaches core (Risk R0):
   * proxies would break core's identity checks and the holder WeakMap key.
   */
  const buildConfig = (): Record<string, unknown> => {
    // Merge `provideBlok` defaults under the raw per-instance config, then
    // de-proxy. `toRaw` unwraps both the config and its `data` so no Vue reactive
    // proxy reaches core (Risk R0): proxies would break core's identity checks
    // and the holder WeakMap key.
    const snapshot = { ...mergeBlokDefaults(toRaw(defaults), toRaw(toValue(config))) } as Record<string, unknown>;

    delete snapshot.holder;
    // Core does not know this key: its save comes through onSave.
    delete snapshot.onSaveWithKey;

    if (snapshot.data !== undefined) {
      snapshot.data = toRaw(snapshot.data);
    }

    return snapshot;
  };

  const teardown = (): void => {
    if (state.current !== null) {
      removeHolder(state.current);
      removeRegistry(state.current);
      removeContentBaseline(state.current);
      try {
        state.current.destroy();
      } catch {
        // destroy may throw — still clean up adapter state
      }
    }

    state.current = null;
    state.session = null;
    state.holder = null;
    editor.value = null;
  };

  const create = (): void => {
    const holder = document.createElement('div');

    state.holder = holder;

    const snapshot = buildConfig();

    // Vue tools reach this registry through their config, and BlokContent finds
    // it through the editor (setRegistry below).
    const registry = createBlockPortalRegistry();
    const liveTools = createLiveTools(snapshot.tools, registry);

    if (snapshot.tools !== undefined) {
      snapshot.tools = liveTools.forCore;
    }

    // Install the stable wrappers for the callbacks the consumer actually
    // passed, and clear the rest: an absent handler must stay absent, because
    // core reads PRESENCE as intent. What was installed is recorded so the
    // watcher below can push later flips instead of recreating the editor.
    const session = createSession();

    session.tools = liveTools;
    const { handlers, presence } = session;

    snapshot.onChange = presence.onChange ? handlers.onChange : undefined;
    snapshot.onSave = presence.onSave ? handlers.onSave : undefined;
    snapshot.onEnter = presence.onEnter ? handlers.onEnter : undefined;
    snapshot.onSubmit = presence.onSubmit ? handlers.onSubmit : undefined;
    snapshot.onBeforeRender = presence.onBeforeRender ? handlers.onBeforeRender : undefined;
    snapshot.onAfterRender = presence.onAfterRender ? handlers.onAfterRender : undefined;

    const fixedCallbacks = createFixedCallbacks(session, session.config.notifier);

    for (const key of ALWAYS_PASSED_CALLBACKS) {
      snapshot[key] = fixedCallbacks[key];
    }
    for (const key of OPT_IN_CALLBACKS) {
      if (session.config[key] !== undefined) {
        snapshot[key] = fixedCallbacks[key];
      }
    }

    // Always every wrapper: core captures them once, and no channel pushes a later presence flip.
    // A falsy pageTitle stays as-is, since any object switches the title on.
    const pageTitle = snapshot.pageTitle as UseBlokConfig['pageTitle'];

    if (pageTitle) {
      const latestTitle = (): TitleConfig => {
        const latest = session.latestConfig().pageTitle;

        return latest !== null && typeof latest === 'object' ? latest : {};
      };

      snapshot.pageTitle = {
        ...(typeof pageTitle === 'object' ? toRaw(pageTitle) : {}),
        onChange: (...args: Parameters<NonNullable<TitleConfig['onChange']>>): void => {
          latestTitle().onChange?.(...args);
        },
        onIconChange: (...args: Parameters<NonNullable<TitleConfig['onIconChange']>>): void => {
          latestTitle().onIconChange?.(...args);
        },
        onCoverChange: (...args: Parameters<NonNullable<TitleConfig['onCoverChange']>>): void => {
          latestTitle().onCoverChange?.(...args);
        },
      };
    }

    state.constructedData = takeSnapshot(snapshot.data as UseBlokConfig['data']);
    // The old editor's last save is already recorded here, and it says nothing
    // about what this editor shows.
    state.lastRenderedData = state.constructedData;
    state.pendingData = undefined;
    emittedEcho.clear();
    appliedTokens.value = takeSnapshot(session.config.style?.tokens);
    appliedI18n.value = takeSnapshot(session.config.i18n);

    const blok = new BlokRuntime({ ...snapshot, holder });

    state.current = blok;
    state.session = session;
    state.constructedCollaboration = snapshot.collaboration as UseBlokConfig['collaboration'];
    setHolder(blok, holder);
    setRegistry(blok, registry);
    // The out-of-band content channel: `<BlokEditor>`'s exposed `render()`
    // changes the document without going through the reactive `data` watcher,
    // so it reports the result here. Without it the watcher's baseline names a
    // document the editor no longer shows, and a controlled `data` set back to
    // that document is deduped away — leaving the editor on the imperative
    // content while the host's state says otherwise.
    setContentBaseline(blok, {
      markRendered: (content): void => {
        // Out-of-band content: what the editor emitted before describes a
        // document it no longer shows, so a later `data` set back to one of
        // those payloads must render instead of being dismissed as an echo.
        emittedEcho.clear();
        state.lastRenderedData = takeSnapshot(content);
      },
    });

    void blok.isReady
      .then(() => {
        if (state.current === blok) {
          editor.value = blok;
        }
      })
      .catch(() => {
        if (state.current === blok) {
          teardown();
        }
      });
  };

  /**
   * The editor the props describe. Null from the moment `recreateKey` moves on:
   * the watchers below run before the recreate, and giving the old editor the
   * next document's props could drop its `onSave` before the last save.
   */
  const currentEditor = (): Blok | null => {
    // Read both first: `session` is not reactive, so a skipped read leaves a watcher asleep.
    const live = editor.value;
    const key = readRecreateKey();

    return state.session === null || Object.is(key, state.session.key) ? live : null;
  };

  // Reactive prop sync. Each watcher also depends on the editor, so it re-applies
  // once the instance appears (the Vue analog of React's `editor` effect-dep).
  // readOnly syncs the full normalized pair: `enabled` always, `hideControls`
  // for the object form and to reset it after that form (`readOnly.set` toggles IN PLACE — see
  // `readOnly.togglesInPlace` — so no recreation is ever needed).
  watch(
    [
      currentEditor,
      () => normalizeReadOnlyConfig(mergedConfig().readOnly).enabled,
      () => normalizeReadOnlyConfig(mergedConfig().readOnly).hideControls,
      () => typeof mergedConfig().readOnly === 'object',
    ],
    ([ed, readOnlyEnabled, hideControls, isObjectForm]) => {
      const { session } = state;

      if (ed && session !== null) {
        const passesOptions = isObjectForm || session.hidesControls;

        session.hidesControls = hideControls;
        void (passesOptions ? ed.readOnly.set(readOnlyEnabled, { hideControls }) : ed.readOnly.set(readOnlyEnabled));
      }
    },
    { immediate: true }
  );

  /**
   * Sends one option to the live editor when it changes. An option that was
   * taken away goes back to the default of core. One that never had a value
   * sends nothing, so it cannot undo what the host set through the editor.
   * @param key - the option
   * @param send - hands the value to the editor
   */
  const syncOption = <Key extends ResettableOption>(
    key: Key,
    send: (ed: Blok, value: NonNullable<UseBlokConfig[Key]> | (typeof CORE_DEFAULTS)[Key]) => void
  ): void => {
    watch(
      [currentEditor, () => mergedConfig()[key]],
      ([ed]) => {
        const sent = state.session?.sentOptions;
        const value = mergedConfig()[key];

        if (!ed || sent === undefined) {
          return;
        }

        if (value !== undefined && value !== null) {
          sent.add(key);
          send(ed, value);
        } else if (sent.delete(key)) {
          send(ed, CORE_DEFAULTS[key]);
        }
      },
      { immediate: true }
    );
  };

  syncOption('hideToolbar', (ed, value) => ed.toolbar.setHidden(value));
  syncOption('toolbarPosition', (ed, value) => ed.toolbar.setPosition(value));
  syncOption('theme', (ed, value) => ed.theme.set(value));
  syncOption('contrast', (ed, value) => ed.contrast.set(value));
  syncOption('width', (ed, value) => ed.width.set(value));

  // Taken away, it keeps the last text: `set(false)` would blank the hint, not restore the default one.
  watch(
    [currentEditor, () => mergedConfig().placeholder],
    ([ed, placeholder]) => {
      if (ed && placeholder !== undefined) {
        ed.placeholder.set(placeholder);
      }
    },
    { immediate: true }
  );

  // Theme tokens were construction-only, so a host with a live light/dark
  // toggle had to recreate the editor or hand-write the global stylesheet Blok
  // already injects. Deep-equal-deduped because `tokens` is typically a fresh
  // object literal; `deep: true` so mutating the same object still propagates.
  watch(
    [currentEditor, () => mergedConfig().style?.tokens],
    ([ed, tokens]) => {
      if (!ed || deepEqual(tokens, appliedTokens.value)) {
        return;
      }

      appliedTokens.value = tokens === undefined ? undefined : { ...tokens };
      ed.tokens.set(tokens ?? {});
    },
    { immediate: true, deep: true }
  );

  // `config.i18n` was consumed once during boot, so a host driving a language
  // switcher had to recreate the editor (losing caret, focus and undo stack)
  // to relabel the UI. This drives the runtime `i18n.update` API instead.
  // Deep-equal-deduped and `deep: true` for the same reasons as tokens.
  // `defaultLocale` is not forwarded: it only affects the INITIAL locale
  // resolution, so it is inert after mount.
  // `create` seeds the baseline: construction already applied that value, so
  // only genuine changes push.
  watch(
    [currentEditor, () => mergedConfig().i18n],
    ([ed, i18n]) => {
      const previous = appliedI18n.value;

      if (!ed || (i18n === undefined && previous?.direction === undefined) || deepEqual(i18n, previous)) {
        return;
      }

      const next = takeSnapshot(i18n);

      appliedI18n.value = next;

      const { locale, messages, direction } = next ?? {};
      // A dropped direction must be cleared, or the editor keeps the old one.
      const nextDirection = direction ?? (previous?.direction === undefined ? undefined : null);

      void ed.i18n.update({
        ...(locale === undefined ? {} : { locale }),
        ...(messages === undefined ? {} : { messages }),
        ...(nextDirection === undefined ? {} : { direction: nextDirection }),
      });
    },
    { immediate: true, deep: true }
  );

  // inlineToolbar re-assigns inline tools in place. Content-compared (not
  // identity-compared) because `boolean | string[]` configs are typically fresh
  // array literals; the baseline is tracked per editor instance so a recreated
  // editor gets the current value applied again. `deep: true` so mutating the
  // same array still propagates (mirrors the tokens watch).
  const appliedInlineToolbar: { editor: Blok | null; value: boolean | string[] | undefined } = {
    editor: null,
    value: undefined,
  };

  watch(
    [currentEditor, () => mergedConfig().inlineToolbar],
    ([ed, inlineToolbar]) => {
      const sent = state.session?.sentOptions;

      if (!ed || sent === undefined) {
        return;
      }

      const wasSet = sent.delete('inlineToolbar');

      if (inlineToolbar !== undefined) {
        sent.add('inlineToolbar');
      } else if (!wasSet) {
        return;
      }

      const next = inlineToolbar ?? CORE_DEFAULTS.inlineToolbar;

      if (appliedInlineToolbar.editor === ed && deepEqual(next, appliedInlineToolbar.value)) {
        return;
      }

      // De-proxy: copy an array so no Vue reactive proxy reaches core.
      const plain = Array.isArray(next) ? [...next] : next;

      appliedInlineToolbar.editor = ed;
      appliedInlineToolbar.value = plain;
      ed.tools.setInlineToolbar(plain);
    },
    { immediate: true, deep: true }
  );

  watch(
    [currentEditor, () => mergedConfig().autofocus],
    ([ed, autofocus]) => {
      if (ed && autofocus) {
        ed.focus();
      }
    },
    { immediate: true }
  );

  // Tool options and the per-tool `toolbox` setting. Core reads both once, so
  // the running editor gets the newest ones here.
  watch(
    () => {
      const { tools } = mergedConfig();

      trackTools(tools);

      return { ed: editor.value, tools, key: readRecreateKey() };
    },
    ({ ed, tools, key }) => {
      // A replaced editor keeps the tools of its own document.
      if (state.session !== null && Object.is(key, state.session.key)) {
        state.session.tools?.update(tools, ed);
      }
    }
  );

  // Live callback config. Callback presence was frozen at construction and IS
  // the semantics in core (`onSubmit` makes Enter serialize-and-submit instead
  // of splitting the block; `onSave` arms the change pipeline), so a `@save`
  // listener or an "Enter sends" toggle added after mount used to need an
  // editor recreate — losing caret and undo history. Diff presence against what
  // is installed and push genuine flips through the runtime `handlers.set` API,
  // writing `undefined` for a callback that disappeared so the change is
  // reversible. Identity is never diffed: the wrappers forward to the latest
  // config already.
  watch(
    [currentEditor, () => JSON.stringify(readHandlerPresence(mergedConfig()))],
    ([ed]) => {
      const { session } = state;

      if (!ed || session === null) {
        return;
      }

      const latest = readHandlerPresence(mergedConfig());
      const applied = session.presence;
      const diff: LiveHandlers = {};
      const changed: { value: boolean } = { value: false };

      const sync = <K extends keyof LiveHandlers>(key: K, write: (value: LiveHandlers[K]) => void): void => {
        if (latest[key] === applied[key]) {
          return;
        }

        applied[key] = latest[key];
        changed.value = true;
        write(latest[key] ? session.handlers[key] : undefined);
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
        ed.handlers.set(diff);
      }
    },
    { immediate: true }
  );

  // Reactive content. `data` seeds the editor at construction; afterwards a new
  // *content* value re-renders via the public render() API — deep-equal-deduped
  // against the baseline (so an unchanged reference, including the editor's own
  // echoed output, is a no-op) and serialized via `renderChain`.
  watch(
    [currentEditor, () => mergedConfig().data],
    ([ed, data]) => {
      if (!ed) {
        return;
      }

      const isFirstRun = state.seededEditor !== ed;

      state.seededEditor = ed;

      if (data === undefined) {
        return;
      }

      const incoming = toRaw(data);

      // A new editor already shows what it was built with. Data that changed
      // before it was ready falls through and renders.
      if (isFirstRun && deepEqual(incoming, state.constructedData)) {
        return;
      }

      // Skipped when this content is what the editor shows or is about to show
      // — re-rendering identical content would needlessly reset the caret. While
      // a render is under way only its content counts: the baseline still names
      // the document before it, and a host going back to that one needs a render.
      //
      // Structural comparison (`equalsOutputData`, not a raw deep-equal): a host
      // that persists the editor's own document and hands back a stripped copy —
      // fresh `time`, dropped ids, no `lastEditedAt` stamp — is still echoing
      // content the editor already shows. `undefined` means "nothing recorded
      // yet", which is NOT an empty document, so it must never match.
      const isRendering = state.pendingData !== undefined;
      const target = isRendering ? state.pendingData : state.lastRenderedData;

      if (target !== undefined && equalsOutputData(incoming, target)) {
        return;
      }

      // Skip stale echoes: content the editor itself emitted via `onSave`
      // recently, arriving back reshaped (fresh envelope, stripped ids) and/or
      // late — after a newer save already replaced the baseline above.
      if (!isRendering && emittedEcho.matches(incoming)) {
        return;
      }

      // Under collaboration the document belongs to the sync service, and
      // render() refuses a wholesale replace — so don't attempt one. The prop's
      // premise ("this value IS the document") does not hold here. Decided
      // against the MOUNTED config, never the current one: `collaboration` is
      // mount-fixed, so a host that drops the key is still driving a
      // collaboration session and deserves the warning rather than a silently
      // rejected render.
      const collaboration = state.constructedCollaboration;

      if (collaboration !== undefined) {
        if (state.collaborationWarnedFor !== ed) {
          state.collaborationWarnedFor = ed;
          console.warn(collaborationDataIgnoredMessage(collaboration.doc));
        }

        return;
      }

      // Genuinely external content takes over: earlier emitted payloads are
      // moot, and keeping them could wrongly no-op a later deliberate revert to
      // one of them.
      emittedEcho.clear();

      // Mark the content in-flight, but DON'T advance the success baseline until
      // the render resolves. A failed render leaves the editor on its last
      // successful content, so the baseline must keep pointing there — otherwise
      // a run of failures would strand it on a never-rendered payload and
      // wrongly dedupe a later retry.
      const queued = takeSnapshot(incoming);

      state.pendingData = queued;
      // `data` may be null (a controlled "clear to empty"); render() throws on
      // null, so normalize null → { blocks: [] } at the boundary.
      // The rejection handler OWNS a failed render: without it the rejection
      // sits in `renderChain` unhandled until the next `data` change attaches a
      // handler, which the runtime reports as an unhandled rejection. Because
      // the chain can no longer reject, no leading catch is needed to keep the
      // next queued render running.
      state.renderChain = state.renderChain
        // A render queued behind a slow one may run after this editor was
        // torn down or replaced; it must not reach the dead editor.
        .then(async () => {
          if (state.current !== ed) {
            return false;
          }
          await ed.render(toRenderableData(incoming));

          return true;
        })
        .then(
          (rendered) => {
            // A replaced editor says nothing about what the current one shows.
            if (rendered && state.current === ed) {
              state.lastRenderedData = queued;
            }
          },
          (error: unknown) => {
            // An editor that is gone rejects because it is gone.
            if (state.current === ed) {
              reportError(error, host?.appContext, host?.proxy, 'blok data render');
            }
          }
        )
        .then(() => {
          // Clear the in-flight marker once settled, unless a newer render has
          // since claimed it (then that newer render owns the clear).
          if (state.pendingData === queued) {
            state.pendingData = undefined;
          }
        });
    },
    { immediate: true }
  );

  // Recreate on recreateKey identity change (the Vue analog of React `deps` /
  // Angular `recreateKey`). Tears the current editor down and rebuilds; the old
  // editor's late isReady is dropped by the identity guard in `create`.
  if (recreateKey !== undefined) {
    // Keeps the config of the current key, for the callbacks a teardown fires.
    watch(
      () => ({ ...mergedConfig() }),
      (latest) => {
        if (state.session !== null && Object.is(readRecreateKey(), state.session.key)) {
          state.session.config = latest;
        }
      }
    );

    watch(readRecreateKey, () => {
      // Before mount (a pending Suspense) there is nothing to replace, and
      // onMounted reads the newest config anyway.
      if (state.started) {
        teardown();
        create();
      }
    });
  }

  onMounted(() => {
    state.started = true;
    create();
  });
  onBeforeUnmount(teardown);

  return editor;
}
