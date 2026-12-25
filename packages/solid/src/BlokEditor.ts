import type { Blok, BlockRenderedPayload, BlocksRenderedPayload } from '@/types';
import { editorDiv } from './attach-editor';
import { BLOK_CONFIG_KEYS } from './config-keys';
import { getContentBaseline } from './content-baseline-map';
import { createBlok } from './createBlok';
import { toPlain } from './plain';
import { useBlokDefaults } from './provider';
import type { Accessor } from './runtime-contract';
import { safeOff } from './safe-off';
import { solid } from './solid-runtime';
import type { BlokEditorHandle, BlokEditorProps, CreateBlokConfig } from './types';

const OWN_KEYS = ['ref', 'recreateKey', 'locale', 'onBlocksRendered', 'onBlockRendered', 'children'] as const;

/** Every config key as a getter over a prop, so a change of one key runs only what reads it. */
const configOf = (props: BlokEditorProps): CreateBlokConfig => {
  const defaults = useBlokDefaults();
  const overrides: { [K in keyof CreateBlokConfig]?: () => CreateBlokConfig[K] } = {
    i18n: () =>
      props.locale === undefined ? props.i18n : { ...(props.i18n ?? defaults().i18n), locale: props.locale },
    // The prop is called below, with the editor. Here it only hides a default one.
    onReady: () => (props.onReady === undefined ? undefined : () => undefined),
  };
  const config: CreateBlokConfig = {};

  for (const key of BLOK_CONFIG_KEYS) {
    Object.defineProperty(config, key, { enumerable: true, get: overrides[key] ?? ((): unknown => props[key]) });
  }

  return config;
};

const createHandle = (instance: Accessor<Blok | null>): BlokEditorHandle => {
  // Untracked: only `instance()` is reactive.
  const now = (): Blok | null => solid.untrack(instance);

  return {
    instance,
    focus: (atEnd) => now()?.focus(atEnd) ?? false,
    save: async () => (await now()?.save()) ?? null,
    async render(data): Promise<void> {
      const editor = now();

      if (editor === null) {
        return;
      }
      const plain = solid.untrack(() => toPlain(data));

      await editor.render(plain);
      getContentBaseline(editor)?.markRendered(plain);
    },
    async clear(): Promise<void> {
      const editor = now();

      if (editor === null) {
        return;
      }
      await editor.clear();
      getContentBaseline(editor)?.markRendered({ blocks: [] });
    },
    async setReadOnly(state): Promise<boolean> {
      const editor = now();

      return editor === null ? false : editor.readOnly.set(state ?? !editor.readOnly.isEnabled);
    },
    confirmLeave: async () => (await now()?.confirmLeave()) ?? true,
  };
};

/** Listen only while the host has a handler. `call` reads the current one. */
const listen = (
  instance: Accessor<Blok | null>,
  event: string,
  isWanted: () => boolean,
  call: (payload?: unknown) => void
): void => {
  const wanted = solid.memo(isWanted);

  solid.effect(
    () => (wanted() ? instance() : null),
    (editor) => {
      if (editor === null) {
        return undefined;
      }
      editor.on(event, call);

      return (): void => safeOff(editor, event, call);
    }
  );
};

/** The whole editor in one component. Other props go on its div. */
export const BlokEditor = (props: BlokEditorProps): unknown => {
  const config = configOf(props);
  const instance = createBlok(
    () => config,
    () => props.recreateKey
  );

  solid.giveRef(
    solid.untrack(() => props.ref),
    createHandle(instance)
  );

  const view = editorDiv(instance, solid.omit(props, [...BLOK_CONFIG_KEYS, ...OWN_KEYS]), {
    attached: (editor) => {
      // An error that leaves an effect stops every root of Solid 2 on the page.
      try {
        props.onReady?.(editor);
      } catch (error) {
        reportError(error);
      }
    },
  });

  listen(
    instance,
    'blocks:rendered',
    () => props.onBlocksRendered !== undefined,
    (payload) => solid.untrack(() => props.onBlocksRendered?.(payload as BlocksRenderedPayload))
  );
  listen(
    instance,
    'block:rendered',
    () => props.onBlockRendered !== undefined,
    (payload) => solid.untrack(() => props.onBlockRendered?.(payload as BlockRenderedPayload))
  );

  return view;
};
