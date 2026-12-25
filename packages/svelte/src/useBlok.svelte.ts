import { getAllContexts, onMount, untrack } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import { Blok as BlokRuntime } from '@bloklabs/core';
import { normalizeReadOnlyConfig } from '@bloklabs/core/adapters';
import type { Blok, LiveHandlers, OutputData } from '@/types';
import { attachEditor } from './attach-editor.js';
import { createBlockPortalRegistry } from './block-portal-registry.svelte.js';
import { removeContentBaseline, setContentBaseline } from './content-baseline-map.js';
import { isPlainObject } from './copy-object.js';
import { follow } from './follow.js';
import { removeHolder, setHolder } from './holder-map.js';
import { BLOK_INSTANCE } from './keys.js';
import { CALLBACK_KEYS, createFixedCallbacks, createHandlers, LIVE_HANDLER_KEYS } from './live-callbacks.js';
import { bindLiveToolConfigFunctions, sameConfig, toolConfigOf } from './live-tool-config.js';
import { snapshot, toPlain } from './plain.svelte.js';
import { readBlokConfig, useBlokDefaults } from './provide-blok.js';
import { removeRegistry, setRegistry } from './registry-map.js';
import {
  alreadyShown,
  CORE_DEFAULTS,
  createContentState,
  queueRender,
  recordSave,
  RESETTABLE_OPTIONS,
  takeOver,
  type ResettableOption,
  type Session,
} from './session.js';
import { createPortalToolboxes, injectRegistry, isSvelteTool, toolboxOf } from './tool-bridge.js';
import type { UseBlokConfig } from './types.js';

export interface UseBlokResult {
  /** The editor, or null before it is ready and after it is destroyed. */
  readonly current: Blok | null;
  /** Puts the editor in an element of your own: `<div {@attach blok.attach}></div>`. */
  readonly attach: Attachment<HTMLElement>;
}

/** Hears saves of an editor that is gone: inside its teardown, or after it. */
export type RetiredSave = (data: OutputData, stage: 'teardown' | 'late') => void;

/** How `BlokEditor` writes `bind:data`. Not part of the public API. */
export interface BlokHooks {
  /** `outgoing`: the last save of a document that `data` is replacing. */
  onSaved(data: OutputData, stage: 'live' | 'outgoing'): void;
  /** Runs first in the teardown, where signals still read their old values. */
  retire(): RetiredSave;
  /** Runs right before a replacement editor reads the config. */
  beforeRecreate(): void;
}

/** The text is the same in every adapter. */
const collaborationDataIgnoredMessage = (doc?: string): string =>
  '[Blok] `data` is ignored while collaboration is on: the document lives on the sync service ' +
  'and is shared with everyone editing it, so replacing it from this editor would overwrite their work. ' +
  `To replace the whole document, call POST /sync/${doc ?? '{doc}'}/reset on your server — ` +
  'it reloads the document from your own document endpoint and every open editor picks it up. ' +
  'To change part of it, use the blocks API (insert/update/delete).';

class LiveEditor {
  /** Raw: core compares its own instance by identity. */
  public current = $state.raw<Blok | null>(null);
}

export function manageBlok(
  config: () => UseBlokConfig,
  recreateKey: (() => unknown) | undefined,
  hooks: BlokHooks | null
): UseBlokResult {
  const defaults = useBlokDefaults();
  // The live map: a context this component sets after the call is in it too.
  const contexts = getAllContexts();

  const live = new LiveEditor();
  const state: { session: Session | null; mounted: boolean } = { session: null, mounted: false };

  const read = <K extends keyof UseBlokConfig>(key: K): UseBlokConfig[K] =>
    readBlokConfig(defaults.current, config(), key);

  /** The session of the ready editor. Reads the signal, so an effect runs again on ready. */
  const readySession = (): Session | null => {
    const { session } = state;

    return live.current !== null && session?.blok === live.current ? session : null;
  };

  const handlerPresent = (key: keyof LiveHandlers): boolean =>
    (key === 'onSave' && hooks !== null) || read(key) !== undefined;

  const readBuildConfig = (): UseBlokConfig => {
    const result: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(defaults.current), ...Object.keys(config())]);

    keys.delete('holder');
    for (const key of keys) {
      const value = toPlain<unknown>(read(key as keyof UseBlokConfig));

      if (value !== undefined) {
        result[key] = value;
      }
    }

    return result;
  };

  /** Push the latest `config` of each Svelte tool to its mounted blocks. */
  const pushToolConfigs = (session: Pick<Session, 'registry' | 'toolConfigs'>, tools: unknown): void => {
    if (!isPlainObject(tools)) {
      return;
    }

    for (const [name, entry] of Object.entries(tools)) {
      if (!isSvelteTool(entry)) {
        continue;
      }
      const latest = toPlain(toolConfigOf(entry));
      const pushed = session.toolConfigs.get(name);

      if (pushed === undefined || !sameConfig(latest, pushed)) {
        session.toolConfigs.set(name, latest);
        session.registry.setToolConfig(name, latest);
      }
    }
  };

  const create = (): void => {
    const built = readBuildConfig();
    const holder = document.createElement('div');
    const registry = createBlockPortalRegistry();
    const resolveToolbox = createPortalToolboxes(registry);
    const content = createContentState(built.data);
    const toolConfigs = new Map<string, Record<string, unknown>>();
    // Set when the editor is on its way out.
    const retired: { callbacks: UseBlokConfig | null; destroying: boolean; onSaved: RetiredSave | undefined } = {
      callbacks: null,
      destroying: false,
      onSaved: undefined,
    };

    // An editor that was replaced keeps the callbacks of its own document.
    const readCallback = <K extends keyof UseBlokConfig>(key: K): UseBlokConfig[K] =>
      retired.callbacks === null ? untrack(() => read(key)) : retired.callbacks[key];

    const handlers = createHandlers(readCallback, { recreateKey: untrack(() => recreateKey?.()) });
    const deliverSave = handlers.onSave;

    handlers.onSave = (data, api): void => {
      if (retired.callbacks !== null) {
        retired.onSaved?.(data, retired.destroying ? 'teardown' : 'late');
      } else {
        const isCurrent = recordSave(content, data);

        hooks?.onSaved(data, isCurrent ? 'live' : 'outgoing');
      }
      deliverSave(data, api);
    };

    const tools = built.tools as Record<string, unknown> | undefined;
    const boundTools = bindLiveToolConfigFunctions(tools, () => untrack(() => read('tools')));
    const presence = new Map(LIVE_HANDLER_KEYS.map((key) => [key, handlerPresent(key)]));

    pushToolConfigs({ registry, toolConfigs }, tools);

    const blok: Blok = new BlokRuntime({
      ...built,
      ...createFixedCallbacks(readCallback, built),
      ...Object.fromEntries(LIVE_HANDLER_KEYS.map((key) => [key, presence.get(key) === true ? handlers[key] : undefined])),
      // Named on its own: the host's `onSave` takes one more argument than the one of core.
      onSave: presence.get('onSave') === true ? handlers.onSave : undefined,
      ...(isPlainObject(boundTools)
        ? { tools: injectRegistry(boundTools, registry, resolveToolbox) as UseBlokConfig['tools'] }
        : {}),
      holder,
    });

    const destroy = (): void => {
      const callbacks = Object.fromEntries(CALLBACK_KEYS.map((name) => [name, untrack(() => read(name))]));

      retired.onSaved = untrack(() => hooks?.retire());
      retired.callbacks = callbacks;
      retired.destroying = true;
      try {
        blok.destroy();
      } catch (error) {
        console.error('[Blok] Destroying the editor failed.', error);
      }
      retired.destroying = false;
      removeHolder(blok);
      removeRegistry(blok);
      removeContentBaseline(blok);
    };

    state.session = {
      blok,
      destroy,
      registry,
      handlers,
      resolveToolbox,
      collaboration: built.collaboration,
      content,
      collaborationWarned: false,
      presence,
      tokens: snapshot(built.style?.tokens),
      i18n: snapshot(built.i18n),
      inlineToolbar: snapshot(built.inlineToolbar),
      hidesControls: normalizeReadOnlyConfig(built.readOnly).hideControls,
      sentOptions: new Set(RESETTABLE_OPTIONS.filter((name) => built[name] !== undefined)),
      toolboxes: new Map(Object.entries(tools ?? {}).map(([name, entry]) => [name, toolboxOf(entry)])),
      toolConfigs,
    };
    setHolder(blok, holder);
    setRegistry(blok, registry);
    setContentBaseline(blok, { markRendered: (shown) => takeOver(content, shown) });

    blok.isReady.then(
      () => {
        if (state.session?.blok === blok) {
          live.current = blok;
        }
      },
      () => {
        if (state.session?.blok === blok) {
          teardown();
        }
      }
    );
  };

  const teardown = (): void => {
    const { session } = state;

    if (session === null) {
      return;
    }
    state.session = null;
    live.current = null;
    session.destroy();
  };

  // First on purpose. A pre-effect made before the children is also cleaned up
  // before them, so the final save still reads a mounted editor. And inside a
  // teardown signals read their old values, so that save goes to the old document.
  const key = $derived(recreateKey?.());

  $effect.pre(() => {
    follow(key);
    if (state.mounted) {
      untrack(() => {
        hooks?.beforeRecreate();
        create();
      });
    }

    return teardown;
  });

  onMount(() => {
    state.mounted = true;
    create();
  });

  // One `$derived` per key: a new config object re-runs only the setters whose value changed.
  const readOnly = $derived(read('readOnly'));
  const readOnlyEnabled = $derived(normalizeReadOnlyConfig(readOnly).enabled);
  const hideControls = $derived(normalizeReadOnlyConfig(readOnly).hideControls);
  const hasReadOnlyOptions = $derived(typeof readOnly === 'object' && readOnly !== null);

  $effect(() => {
    const session = readySession();
    const enabled = readOnlyEnabled;
    const hidden = hideControls;
    const hasOptions = hasReadOnlyOptions;

    if (session === null) {
      return;
    }
    // Core keeps the last `hideControls` it got, so a plain `true` must reset it.
    const options = hasOptions || session.hidesControls ? { hideControls: hidden } : undefined;
    const ed = session.blok;

    session.hidesControls = hidden;
    untrack(() => void (options === undefined ? ed.readOnly.set(enabled) : ed.readOnly.set(enabled, options)));
  });

  /**
   * Follows an option that has a default in core. Taken away, it goes back to that.
   * Never set, it sends nothing, so it cannot undo what the host set by hand.
   */
  const followOption = <K extends ResettableOption>(
    name: K,
    send: (editor: Blok, value: NonNullable<UseBlokConfig[K]>) => void
  ): void => {
    const option = $derived(read(name));

    $effect(() => {
      const session = readySession();
      const value = option;

      if (session === null || (value === undefined && !session.sentOptions.has(name))) {
        return;
      }
      if (value === undefined) {
        session.sentOptions.delete(name);
      } else {
        session.sentOptions.add(name);
      }
      untrack(() => send(session.blok, value ?? CORE_DEFAULTS[name]));
    });
  };

  followOption('hideToolbar', (ed, hidden) => ed.toolbar.setHidden(hidden));
  followOption('toolbarPosition', (ed, position) => ed.toolbar.setPosition(position));
  followOption('theme', (ed, mode) => ed.theme.set(mode));
  followOption('contrast', (ed, mode) => ed.contrast.set(mode));
  followOption('width', (ed, mode) => ed.width.set(mode));

  const placeholder = $derived(read('placeholder'));

  $effect(() => {
    const ed = readySession()?.blok;
    const text = placeholder;

    // `false` clears the placeholder. Core cannot bring its default hint back,
    // so a placeholder that is taken away keeps its last text.
    if (ed !== undefined && text !== undefined) {
      untrack(() => ed.placeholder.set(text));
    }
  });

  const autofocus = $derived(read('autofocus'));

  $effect(() => {
    const ed = readySession()?.blok;

    if (ed !== undefined && autofocus === true) {
      untrack(() => ed.focus());
    }
  });

  // The next four compare by content: their values are often new objects with the
  // same content. The copy is made inside the effect, so an edit in place is seen.
  const tokens = $derived(read('style')?.tokens);

  $effect(() => {
    const session = readySession();
    const next = snapshot(tokens);

    if (session === null || (next === undefined && session.tokens === undefined) || sameConfig(next, session.tokens)) {
      return;
    }
    session.tokens = next;
    untrack(() => session.blok.tokens.set({ ...next }));
  });

  const i18n = $derived(read('i18n'));

  $effect(() => {
    const session = readySession();
    const next = snapshot(i18n);

    if (session === null) {
      return;
    }
    const hadDirection = session.i18n?.direction !== undefined;

    if ((next === undefined && !hadDirection) || sameConfig(next, session.i18n)) {
      return;
    }
    session.i18n = next;

    const { locale, messages, direction } = next ?? {};
    // A dropped direction must be cleared, or the editor keeps the old one.
    const nextDirection = direction ?? (hadDirection ? null : undefined);

    untrack(
      () =>
        void session.blok.i18n.update({
          ...(locale === undefined ? {} : { locale }),
          ...(messages === undefined ? {} : { messages }),
          ...(nextDirection === undefined ? {} : { direction: nextDirection }),
        })
    );
  });

  const inlineToolbar = $derived(read('inlineToolbar'));

  $effect(() => {
    const session = readySession();
    const next = snapshot(inlineToolbar);

    if (
      session === null ||
      (next === undefined && session.inlineToolbar === undefined) ||
      sameConfig(next, session.inlineToolbar)
    ) {
      return;
    }
    session.inlineToolbar = next;
    untrack(() => session.blok.tools.setInlineToolbar(next ?? true));
  });

  // Reads through getters and proxies in `tools`, so a config edited in place is pushed too.
  $effect(() => {
    const session = readySession();
    const tools = read('tools') as Record<string, unknown> | undefined;

    if (session === null || !isPlainObject(tools)) {
      return;
    }
    pushToolConfigs(session, tools);

    for (const [name, entry] of Object.entries(tools)) {
      const latest = toPlain(toolboxOf(entry));

      // Only a tool the editor was built with can change.
      if (!session.toolboxes.has(name) || sameConfig(latest, session.toolboxes.get(name))) {
        continue;
      }
      session.toolboxes.set(name, latest);
      untrack(() => {
        const toolbox = session.resolveToolbox(name, entry, latest);

        session.blok.tools.update(name, { toolbox: toolbox as never });
      });
    }
  });

  // Only presence is pushed: each wrapper already calls the host's current handler.
  const presence = $derived(LIVE_HANDLER_KEYS.filter(handlerPresent).join(' '));

  $effect(() => {
    const session = readySession();
    const present = presence.split(' ');

    if (session === null) {
      return;
    }
    const changed = LIVE_HANDLER_KEYS.filter((name) => present.includes(name) !== session.presence.get(name));

    if (changed.length === 0) {
      return;
    }
    changed.forEach((name) => session.presence.set(name, present.includes(name)));
    const diff: LiveHandlers = Object.fromEntries(
      changed.map((name) => [name, present.includes(name) ? session.handlers[name] : undefined])
    );

    untrack(() => session.blok.handlers.set(diff));
  });

  const data = $derived(read('data'));

  $effect(() => {
    const session = readySession();
    const raw = data;

    // `lastEmitted` is plain, so it equals `raw` only for a `$state.raw` document.
    if (session === null || raw === undefined || raw === session.content.lastEmitted) {
      return;
    }
    const next = toPlain(raw);

    untrack(() => {
      if (alreadyShown(session.content, next)) {
        return;
      }

      // Judged by the config the editor was built with: dropping the key later
      // does not end the session.
      if (session.collaboration !== undefined) {
        if (!session.collaborationWarned) {
          session.collaborationWarned = true;
          console.warn(collaborationDataIgnoredMessage(session.collaboration.doc));
        }

        return;
      }
      queueRender(session, next, () => state.session === session);
    });
  });

  return {
    get current(): Blok | null {
      return live.current;
    },
    attach: (container) => {
      const ed = live.current;

      if (ed === null) {
        return undefined;
      }
      const context = new Map(contexts);

      context.set(BLOK_INSTANCE, {
        get current(): Blok | null {
          return live.current;
        },
      });

      return attachEditor(ed, container, context);
    },
  };
}

/**
 * Create an editor and keep it in step with a config. Call it during component
 * init, and show it with `BlokContent` or `attach`.
 *
 * ```svelte
 * const blok = useBlok(() => ({ tools, theme, data }));
 * <BlokContent editor={blok.current} />
 * ```
 *
 * Every key in the docs of `UseBlokConfig` that is marked live is applied in
 * place. The rest is read once, when the editor is built.
 * @param config - reads the config
 * @param recreateKey - reads a key; when it changes, a new editor replaces the old one
 */
export function useBlok(config: () => UseBlokConfig, recreateKey?: () => unknown): UseBlokResult {
  return manageBlok(config, recreateKey, null);
}
