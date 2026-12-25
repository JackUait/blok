import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  onUpdated,
  ref,
  toRaw,
  watch,
  type ComponentInternalInstance,
  type PropType,
} from 'vue';
import { EMPTY_OUTPUT_DATA } from '@bloklabs/core/adapters';
import { useBlok } from './useBlok';
import { BlokContent } from './BlokContent';
import { getContentBaseline } from './content-baseline-map';
import { BLOK_EDITOR_CONFIG_KEYS } from './config-keys';
import { useBlokDefaults } from './provide-blok';
import { reportError } from './report-error';
import { safeOff } from './safe-off';
import type {
  API,
  BlockRenderedPayload,
  BlocksRenderedPayload,
  BlockMutationEvent,
  BlokConfig,
  EditorWidth,
  ContrastMode,
  OutputData,
  ResolvedContrast,
  ResolvedTheme,
  ThemeMode,
} from '@/types';
import type { SavedWithKey, UseBlokConfig } from './types';

/** One `save-with-key` listener, or several, as Vue stores them. */
type SaveWithKeyListener = ((saved: SavedWithKey) => void) | Array<(saved: SavedWithKey) => void>;

/** What the component was given when a config was read. */
interface HostBinding {
  listeners: Record<string, unknown> | null;
  saveWithKeyListeners: Record<string, unknown>;
  recreateKey: unknown;
  data: OutputData | undefined;
}

/**
 * Sends the component's events. Vue's `emit` does it, except after unmount,
 * when `emit` drops everything, and for a replaced editor, whose events belong
 * to listeners `emit` no longer knows.
 * @param instance - the component instance
 */
const createEventSender = (instance: ComponentInternalInstance | null): {
  live(key: string, payload: unknown, emit: () => void): void;
  directly(listeners: Record<string, unknown> | null, key: string, payload: unknown): void;
} => {
  // `.once` listeners that ran, and how: Vue does not know about direct calls.
  const ranOnce = new Map<string, 'emit' | 'directly'>();

  const directly = (listeners: Record<string, unknown> | null, key: string, payload: unknown): void => {
    const once = listeners?.[`${key}Once`];
    const isOnceDue = once !== undefined && !ranOnce.has(key);

    if (isOnceDue) {
      ranOnce.set(key, 'directly');
    }

    // Vue stores one listener as a function, and several as an array.
    const handlers: unknown[] = [listeners?.[key], isOnceDue ? once : undefined].flat();

    for (const handler of handlers) {
      if (typeof handler !== 'function') {
        continue;
      }

      try {
        Reflect.apply(handler, undefined, [payload]);
      } catch (error) {
        reportError(error, instance?.appContext, instance?.proxy, 'component event handler');
      }
    }
  };

  return {
    directly,
    live: (key, payload, emit) => {
      const listeners = instance?.vnode.props ?? null;

      // Vue would run the `.once` listener a second time.
      if (ranOnce.get(key) === 'directly') {
        directly(listeners, key, payload);

        return;
      }

      if (listeners?.[`${key}Once`] !== undefined) {
        ranOnce.set(key, 'emit');
      }

      emit();
    },
  };
};

/**
 * The blessed all-in-one component for embedding Blok in Vue. Wires `useBlok`
 * and `BlokContent`, maps Vue emits onto the core config callbacks (gated on
 * listener presence, since their mere presence makes core do extra work), and
 * threads the return-valued transform hooks through.
 *
 * Every declared prop is removed from `$attrs`, so any extra attribute
 * (`id`/`class`/`aria-*`/`data-*`) falls through to the editor container.
 */
export const BlokEditor = defineComponent({
  name: 'BlokEditor',
  // Bind fallthrough attrs explicitly onto the container (below) instead of
  // relying on implicit double-fallthrough through BlokContent.
  inheritAttrs: false,
  // Reactive config + seed props. `default: undefined` on the boolean props keeps
  // an unset prop `undefined` (Vue otherwise coerces absent Boolean props to
  // false), so `provideBlok` defaults can apply and core can coerce.
  props: {
    autofocus: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    defaultBlock: { type: String, default: undefined },
    dataModel: { type: String as PropType<BlokConfig['dataModel']>, default: undefined },
    placeholder: { type: [String, Boolean] as PropType<string | false>, default: undefined },
    sanitizer: { type: Object as PropType<BlokConfig['sanitizer']>, default: undefined },
    hideToolbar: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    toolbarPosition: { type: String as PropType<BlokConfig['toolbarPosition']>, default: undefined },
    maxHistoryLength: { type: Number, default: undefined },
    historyDebounceTime: { type: Number, default: undefined },
    newGroupDelay: { type: Number, default: undefined },
    globalUndoRedo: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    tools: { type: Object as PropType<BlokConfig['tools']>, default: undefined },
    data: { type: Object as PropType<OutputData>, default: undefined },
    minHeight: { type: Number, default: undefined },
    loader: { type: [Boolean, Object] as PropType<BlokConfig['loader']>, default: undefined },
    logLevel: { type: String as PropType<BlokConfig['logLevel']>, default: undefined },
    // [Boolean, Object]: the object form ({ hideControls }) must not be dropped
    // or dev-warned — it always means read-only enabled (reactive contract).
    readOnly: { type: [Boolean, Object] as PropType<BlokConfig['readOnly']>, default: undefined },
    i18n: { type: Object as PropType<BlokConfig['i18n']>, default: undefined },
    /** Short for `i18n.locale`. It wins over the one in `i18n`, and changes the language in place. */
    locale: { type: String, default: undefined },
    link: { type: Object as PropType<BlokConfig['link']>, default: undefined },
    linkPaste: { type: Object as PropType<BlokConfig['linkPaste']>, default: undefined },
    inlineToolbar: { type: [Array, Boolean] as PropType<string[] | boolean>, default: undefined },
    inlineEmoji: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    recentBlocks: { type: [Boolean, Object] as PropType<BlokConfig['recentBlocks']>, default: undefined },
    find: { type: [Boolean, Object] as PropType<BlokConfig['find']>, default: undefined },
    tunes: { type: Array as PropType<string[]>, default: undefined },
    style: { type: Object as PropType<BlokConfig['style']>, default: undefined },
    theme: { type: String as PropType<ThemeMode>, default: undefined },
    contrast: { type: String as PropType<ContrastMode>, default: undefined },
    scrollToBlock: { type: Object as PropType<BlokConfig['scrollToBlock']>, default: undefined },
    user: { type: Object as PropType<BlokConfig['user']>, default: undefined },
    resolveUser: { type: Function as PropType<BlokConfig['resolveUser']>, default: undefined },
    people: { type: Object as PropType<BlokConfig['people']>, default: undefined },
    dates: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    notifierPosition: { type: String as PropType<BlokConfig['notifierPosition']>, default: undefined },
    notifier: { type: Function as PropType<BlokConfig['notifier']>, default: undefined },
    width: { type: String as PropType<EditorWidth>, default: undefined },
    onBeforeRender: { type: Function as PropType<BlokConfig['onBeforeRender']>, default: undefined },
    onBeforePaste: { type: Function as PropType<BlokConfig['onBeforePaste']>, default: undefined },
    // Return-valued hook (the boolean is the "handled" signal), so it is a
    // declared prop copied into the config — not an emit-mapped callback.
    onEnter: { type: Function as PropType<BlokConfig['onEnter']>, default: undefined },
    // Fire-and-forget submit hook (Enter-to-send) — a declared prop copied into
    // config, delivering the serialized document.
    onSubmit: { type: Function as PropType<BlokConfig['onSubmit']>, default: undefined },
    // Fire-and-forget error channel — a plain declared prop copied into config.
    onError: { type: Function as PropType<BlokConfig['onError']>, default: undefined },
    onImageFailure: { type: Function as PropType<BlokConfig['onImageFailure']>, default: undefined },
    /** Host-supplied per-type block migrations applied at load. */
    migrations: { type: Object as PropType<BlokConfig['migrations']>, default: undefined },
    /** Editor-level uploader, routed by asset kind (images, video, audio, files). */
    uploader: { type: Object as PropType<BlokConfig['uploader']>, default: undefined },
    /** Convert uploaded photos and videos into several formats, rendered best-first. */
    media: { type: Object as PropType<BlokConfig['media']>, default: undefined },
    /** Base URL of a service speaking Blok's upload and unfurl contracts. */
    server: { type: String as PropType<BlokConfig['server']>, default: undefined },
    /** Endpoint in your app that mints a short-lived access pass for the current user. */
    ticket: { type: String as PropType<BlokConfig['ticket']>, default: undefined },
    /** Load on mount and save on change, against your own endpoint. */
    persistence: { type: Object as PropType<BlokConfig['persistence']>, default: undefined },
    /** Real-time multiplayer against the server's sync service. Mutually exclusive with persistence. */
    collaboration: { type: Object as PropType<BlokConfig['collaboration']>, default: undefined },
    /** Your app's id for this document; tabs showing the same id stay in sync. Mount-fixed. */
    documentId: { type: String as PropType<BlokConfig['documentId']>, default: undefined },
    /** Live sync between tabs of this browser. On by default. */
    tabSync: { type: [Boolean, Object] as PropType<BlokConfig['tabSync']>, default: undefined },
    /** Opt-in: clicks on the host page below the editor append a block. */
    captureClicksBelowEditor: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    /** The built-in page title and icon. */
    pageTitle: { type: [Boolean, Object] as PropType<BlokConfig['pageTitle']>, default: undefined },
    /** Agent settings: hidden tools or actions, and per-tool guidance. */
    agent: { type: Object as PropType<BlokConfig['agent']>, default: undefined },
    /** Changing this prop's identity destroys and recreates the editor. */
    recreateKey: { type: null as unknown as PropType<unknown> },
    // The `save-with-key` event. It must stay a prop and out of `emits`: Vue skips
    // the update when a declared emit's listener turns from undefined into a function.
    // Props also accept the `onSave-with-key` spelling of `v-on="{ … }"`.
    onSaveWithKey: { type: [Function, Array] as PropType<SaveWithKeyListener>, default: undefined },
    onSaveWithKeyOnce: { type: [Function, Array] as PropType<SaveWithKeyListener>, default: undefined },
  },
  emits: {
    ready: (_instance: unknown): boolean => true,
    change: (_payload: { api: API; event: BlockMutationEvent | BlockMutationEvent[] }): boolean => true,
    save: (_data: OutputData): boolean => true,
    'update:data': (_data: OutputData): boolean => true,
    'after-render': (_api: API): boolean => true,
    'theme-change': (_theme: ResolvedTheme): boolean => true,
    'contrast-change': (_contrast: ResolvedContrast): boolean => true,
    'blocks-rendered': (_payload: BlocksRenderedPayload): boolean => true,
    'block-rendered': (_payload: BlockRenderedPayload): boolean => true,
  },
  setup(props, { emit, expose, attrs }) {
    const instance = getCurrentInstance();
    const defaults = useBlokDefaults();

    /**
     * The `onXxx` keys currently on the component's vnode, as a sorted, stable
     * string. Emit-mapped listeners (`@change`, `@save`, `v-model:data`,
     * `@after-render`, …) are not declared props, so `vnode.props` is the only
     * place they exist.
     */
    const readListenerKeys = (): string => {
      const vnodeProps = instance?.vnode.props;

      if (vnodeProps == null) {
        return '';
      }

      return Object.keys(vnodeProps)
        .filter((key) => key.startsWith('on'))
        .sort()
        .join('|');
    };

    /**
     * Reactive mirror of `readListenerKeys()`. `vnode.props` is a plain object
     * Vue swaps out on each patch — reading it tracks nothing, so a host that
     * added or removed a listener WITHOUT also changing a reactive prop never
     * re-ran the config snapshot and the flip was silently lost (core reads
     * callback PRESENCE as intent: `onSave` arms the change pipeline).
     *
     * This ref is the missing reactive source. It is READ by `hasListener` (so
     * every watcher that snapshots the config depends on it) and WRITTEN only
     * from `onUpdated` — never from the snapshot itself, which would make the
     * read its own write and self-trigger an endless update loop. Storing the
     * key set rather than a counter makes "bump only on a genuine presence
     * change" structural: re-assigning an equal string is inert.
     *
     * One case stays out of reach, and it is Vue's, not the ref's:
     * `hasPropsChanged` skips keys that name a declared emit, so REPLACING one
     * emit listener with a different one while the vnode's prop count and every
     * other prop stay identical (`@change` out, `@save` in, nothing else moving)
     * skips the child update entirely — no hook fires anywhere. Anything that
     * also changes the prop count, including plain add/remove, updates.
     */
    const listenerKeys = ref(readListenerKeys());

    onUpdated(() => {
      listenerKeys.value = readListenerKeys();
    });

    const events = createEventSender(instance);

    /** Listener presence (the Vue analog of Angular's `output.observed`). */
    const hasListener = (handlerKey: string): boolean => {
      const keys = listenerKeys.value.split('|');

      // `@save.once` compiles to `onSaveOnce`.
      return keys.includes(handlerKey) || keys.includes(`${handlerKey}Once`);
    };

    const saveWithKeyListeners = (from: typeof props): Record<string, unknown> => {
      const { onSaveWithKey, onSaveWithKeyOnce } = from;

      return { onSaveWithKey, onSaveWithKeyOnce };
    };

    // Computed, so a new function for the same event does not re-read the config.
    const wantsSaveWithKey = computed(() =>
      Object.values(saveWithKeyListeners(props)).flat().some((listener) => typeof listener === 'function'));

    /** True for a config the editor of an earlier `recreateKey` still uses. */
    const isReplaced = (binding: HostBinding): boolean => !Object.is(props.recreateKey, binding.recreateKey);

    /**
     * Snapshot the props + gated emit-callbacks into a `UseBlokConfig`. App-wide
     * `provideBlok` defaults are merged in by `useBlok` (the lifecycle engine),
     * so this component stays thin and the escape-hatch path honors defaults too
     * — mirroring React, where only `useBlok` merges.
     */
    const buildConfig = (): UseBlokConfig => {
      const config: Record<string, unknown> = {};
      const binding: HostBinding = {
        listeners: instance?.vnode.props ?? null,
        saveWithKeyListeners: saveWithKeyListeners(toRaw(props)),
        recreateKey: props.recreateKey,
        data: toRaw(props.data),
      };

      for (const key of BLOK_EDITOR_CONFIG_KEYS) {
        const value = props[key];

        if (value !== undefined) {
          config[key] = value;
        }
      }

      if (props.locale !== undefined) {
        // `provideBlok` messages too: an own `i18n` replaces the provided one.
        config.i18n = { ...(props.i18n ?? defaults.i18n), locale: props.locale };
      }

      if (hasListener('onChange')) {
        config.onChange = (api: API, event: BlockMutationEvent | BlockMutationEvent[]): void => {
          const payload = { api, event };

          if (isReplaced(binding)) {
            events.directly(binding.listeners, 'onChange', payload);

            return;
          }

          events.live('onChange', payload, () => emit('change', payload));
        };
      }

      // onSave makes core serialize on every change batch — wire it only when a
      // v-model:data binding or an explicit @save listener consumes it.
      if (hasListener('onSave') || hasListener('onUpdate:data')) {
        config.onSave = (data: OutputData): void => {
          const replaced = isReplaced(binding);

          // destroy()'s final save lands after unmount, or after the props moved
          // on to the next document.
          if (replaced || instance?.isUnmounted === true) {
            // `v-model:data` is the next document's by now, so writing the old
            // one there would overwrite it. `save` still delivers the edit.
            if (!replaced || toRaw(props.data) === binding.data) {
              events.directly(binding.listeners, 'onUpdate:data', data);
            }
            events.directly(binding.listeners, 'onSave', data);

            return;
          }

          events.live('onUpdate:data', data, () => emit('update:data', data));
          events.live('onSave', data, () => emit('save', data));
        };
      }

      if (wantsSaveWithKey.value) {
        config.onSaveWithKey = (saved: SavedWithKey): void => {
          // As for onSave: `emit` cannot deliver the last save of a gone editor.
          if (isReplaced(binding) || instance?.isUnmounted === true) {
            events.directly(binding.saveWithKeyListeners, 'onSaveWithKey', saved);

            return;
          }

          // The typed `emit` knows only the events in `emits`.
          events.live('onSaveWithKey', saved, () => instance?.emit('save-with-key', saved));
        };
      }

      if (hasListener('onAfterRender')) {
        config.onAfterRender = (api: API): void => {
          emit('after-render', api);
        };
      }

      if (hasListener('onThemeChange')) {
        config.onThemeChange = (resolved: ResolvedTheme): void => {
          emit('theme-change', resolved);
        };
      }

      if (hasListener('onContrastChange')) {
        config.onContrastChange = (resolved: ResolvedContrast): void => {
          emit('contrast-change', resolved);
        };
      }

      return config;
    };

    const editor = useBlok(
      () => buildConfig(),
      () => props.recreateKey
    );

    // Subscribe to the editor's rendered-lifecycle events once it exists (gated
    // on the emits being listened). `onCleanup` unsubscribes when the instance is
    // replaced or the component unmounts. `listenerKeys` is a source too, so a
    // listener added after mount subscribes instead of waiting for a recreate —
    // presence is re-read from scratch each run, and the cleanup keeps the
    // subscriptions balanced.
    watch([editor, listenerKeys], ([ed], _previous, onCleanup) => {
      if (ed === null) {
        return;
      }

      const subscriptions: Array<[string, (payload?: unknown) => void]> = [];

      if (hasListener('onBlocksRendered')) {
        const handler = (payload?: unknown): void => emit('blocks-rendered', payload as BlocksRenderedPayload);

        ed.on('blocks:rendered', handler);
        subscriptions.push(['blocks:rendered', handler]);
      }

      if (hasListener('onBlockRendered')) {
        const handler = (payload?: unknown): void => emit('block-rendered', payload as BlockRenderedPayload);

        ed.on('block:rendered', handler);
        subscriptions.push(['block:rendered', handler]);
      }

      onCleanup(() => {
        for (const [name, handler] of subscriptions) {
          safeOff(ed, name, handler);
        }
      });
    });

    // Emit `ready` once per editor, after the instance is published to the ref
    // (and to `expose` below), so a consumer reading the instance inside the
    // handler — or via a template ref — sees the live editor. The last-emitted
    // instance is held in an object to avoid `let` reassignment.
    const readyState: { last: typeof editor.value } = { last: null };

    watch(editor, (ed) => {
      if (ed !== null && ed !== readyState.last) {
        readyState.last = ed;
        emit('ready', ed);
      }
    });

    // Curated imperative facade (delegates to the live instance; no-ops until
    // ready). `instance` is live (null before ready, the Blok after).
    expose({
      instance: computed(() => editor.value),
      save: (): ReturnType<NonNullable<typeof editor.value>['save']> | undefined => editor.value?.save(),
      confirmLeave: (): Promise<boolean> => editor.value?.confirmLeave() ?? Promise.resolve(true),
      focus: (atEnd?: boolean): void => {
        editor.value?.focus(atEnd);
      },
      /**
       * Replace the editor content.
       *
       * Safe to mix with a controlled `data` prop: the rendered document
       * becomes the adapter's content baseline once the call lands, so a later
       * `data` change back to the previous document still re-renders instead of
       * being deduped against a baseline the editor no longer reflects.
       * Recorded only on the RESOLVED path — a failed render leaves the editor
       * on its previous content, and a baseline naming content it never showed
       * would dedupe away the correcting update.
       * @param data - the document to render
       */
      render: (data: OutputData): Promise<void> | undefined => {
        const ed = editor.value;

        if (ed === null) {
          return undefined;
        }

        return ed.render(data).then(() => {
          getContentBaseline(ed)?.markRendered(data);
        });
      },
      /** Removes all content. Like `render`, safe to mix with a controlled `data` prop. */
      clear: async (): Promise<void> => {
        const ed = editor.value;

        if (ed !== null) {
          await ed.clear();
          getContentBaseline(ed)?.markRendered(EMPTY_OUTPUT_DATA);
        }
      },
      /** Sets read-only mode, or toggles it without `state`. Resolves to the new state. */
      setReadOnly: async (state?: boolean): Promise<boolean> => {
        const ed = editor.value;

        return ed === null ? false : ed.readOnly.set(state ?? !ed.readOnly.isEnabled);
      },
    });

    return () => h(BlokContent, { editor: editor.value, ...attrs });
  },
});
