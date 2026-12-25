import { deepEqual, normalizeReadOnlyConfig } from '@bloklabs/core/adapters';
import type { Blok, LiveHandlers, TitleConfig } from '@bloklabs/core';

import { clonePlain } from './clone-plain';
import type { BlokAngularConfig } from './types';

/** Config values core can change on a live editor. */
export interface LiveOptions {
  readOnly: BlokAngularConfig['readOnly'];
  hideToolbar: BlokAngularConfig['hideToolbar'];
  toolbarPosition: BlokAngularConfig['toolbarPosition'];
  inlineToolbar: BlokAngularConfig['inlineToolbar'];
  theme: BlokAngularConfig['theme'];
  contrast: BlokAngularConfig['contrast'];
  width: BlokAngularConfig['width'];
  placeholder: BlokAngularConfig['placeholder'];
  tokens: Record<string, string> | undefined;
  i18n: BlokAngularConfig['i18n'];
}

export type LiveOptionKey = keyof LiveOptions;

/**
 * Reads the live options out of a config.
 * @param config - a merged editor config
 */
export const readLiveOptions = (config: Partial<BlokAngularConfig>): LiveOptions => ({
  readOnly: config.readOnly,
  hideToolbar: config.hideToolbar,
  toolbarPosition: config.toolbarPosition,
  inlineToolbar: config.inlineToolbar,
  theme: config.theme,
  contrast: config.contrast,
  width: config.width,
  placeholder: config.placeholder,
  tokens: config.style?.tokens,
  i18n: config.i18n,
});

export const LIVE_OPTION_KEYS: readonly LiveOptionKey[] = [
  'readOnly',
  'hideToolbar',
  'toolbarPosition',
  'inlineToolbar',
  'theme',
  'contrast',
  'width',
  'placeholder',
  'tokens',
  'i18n',
];

/** Sends one value to the editor. Returns false when there was nothing to send. */
type Push<Value> = (editor: Blok, value: Value, previous: Value) => boolean;

/**
 * An option that was taken away goes back to the default of core. One that never
 * had a value sends nothing, so it cannot undo what the host set through the editor.
 * @param coreDefault - what core uses for an option that has no value
 * @param send - hands the value to the editor
 */
const orDefault = <Value>(
  coreDefault: NonNullable<Value>,
  send: (editor: Blok, value: NonNullable<Value>) => void
): Push<Value> =>
  (editor, value, previous) => {
    if ((value ?? previous ?? undefined) === undefined) {
      return false;
    }
    send(editor, value ?? coreDefault);

    return true;
  };

const PUSH: { readonly [Key in LiveOptionKey]: Push<LiveOptions[Key]> } = {
  readOnly: (editor, value, previous) => {
    const { enabled, hideControls } = normalizeReadOnlyConfig(value);

    // Core keeps the last hideControls it got, so a plain boolean must reset it.
    if ((typeof value === 'object' && value !== null) || normalizeReadOnlyConfig(previous).hideControls) {
      void editor.readOnly.set(enabled, { hideControls });
    } else {
      void editor.readOnly.set(enabled);
    }

    return true;
  },
  hideToolbar: (editor, value, previous) => {
    // A dropped option matters only while the toolbar is hidden.
    if ((value ?? undefined) === undefined && previous !== true) {
      return false;
    }
    editor.toolbar.setHidden(value ?? false);

    return true;
  },
  toolbarPosition: orDefault<LiveOptions['toolbarPosition']>('left', (editor, value) => editor.toolbar.setPosition(value)),
  inlineToolbar: orDefault<LiveOptions['inlineToolbar']>(true, (editor, value) => editor.tools.setInlineToolbar(value)),
  theme: orDefault<LiveOptions['theme']>('auto', (editor, value) => editor.theme.set(value)),
  contrast: orDefault<LiveOptions['contrast']>('auto', (editor, value) => editor.contrast.set(value)),
  width: orDefault<LiveOptions['width']>('narrow', (editor, value) => editor.width.set(value)),
  placeholder: (editor, value) => {
    // Taken away, it keeps the last text: `set(false)` would blank the hint, not restore the default one.
    if (value === undefined || value === null) {
      return false;
    }
    editor.placeholder.set(value);

    return true;
  },
  tokens: orDefault<LiveOptions['tokens']>({}, (editor, value) => editor.tokens.set(value)),
  i18n: (editor, value, previous) => {
    if (value === undefined && previous?.direction === undefined) {
      return false;
    }

    const { locale, messages, direction } = value ?? {};
    // A dropped direction must be cleared, or the editor keeps the old one.
    const nextDirection = direction ?? (previous?.direction === undefined ? undefined : null);

    void editor.i18n.update({
      ...(locale === undefined ? {} : { locale }),
      ...(messages === undefined ? {} : { messages }),
      ...(nextDirection === undefined ? {} : { direction: nextDirection }),
    });

    return true;
  },
};

/** Remembers what one editor shows and sends it only what changed. */
export class LiveOptionSync {
  private readonly applied: LiveOptions;

  /**
   * @param editor - the live editor
   * @param constructed - the config that editor was built from
   */
  public constructor(private readonly editor: Blok, constructed: Partial<BlokAngularConfig>) {
    // The core constructor does not read `width`, so a new editor does not have it yet.
    this.applied = { ...clonePlain(readLiveOptions(constructed)), width: undefined };
  }

  /**
   * @param key - the option
   * @param value - the value the host wants now
   * @param force - send it even when the editor already has it
   */
  public sync<Key extends LiveOptionKey>(key: Key, value: LiveOptions[Key], force = false): void {
    const previous = this.applied[key];

    if (!force && deepEqual(value, previous)) {
      return;
    }

    if (PUSH[key](this.editor, value, previous)) {
      // A copy: a host that edits its object in place must not edit the baseline too.
      this.applied[key] = clonePlain(value);
    }
  }
}

/**
 * Handlers that differ from the installed ones. A dropped handler is written as
 * `undefined`, because in core its presence alone changes behavior.
 * @param next - handlers the host wants now
 * @param installed - handlers on the live editor
 * @returns the change to send, or null when there is none
 */
export const diffLiveHandlers = (next: LiveHandlers, installed: LiveHandlers): LiveHandlers | null => {
  const diff: LiveHandlers = {
    ...(next.onChange === installed.onChange ? {} : { onChange: next.onChange }),
    ...(next.onSave === installed.onSave ? {} : { onSave: next.onSave }),
    ...(next.onEnter === installed.onEnter ? {} : { onEnter: next.onEnter }),
    ...(next.onSubmit === installed.onSubmit ? {} : { onSubmit: next.onSubmit }),
    ...(next.onBeforeRender === installed.onBeforeRender ? {} : { onBeforeRender: next.onBeforeRender }),
    ...(next.onAfterRender === installed.onAfterRender ? {} : { onAfterRender: next.onAfterRender }),
  };

  return Object.keys(diff).length === 0 ? null : diff;
};

const titleHooks = ({ pageTitle }: Partial<BlokAngularConfig>): TitleConfig =>
  typeof pageTitle === 'object' && pageTitle !== null ? pageTitle : {};

/**
 * Hooks core reads once, wrapped to call the latest one. Most are always
 * installed, so the host can add one later. `resolveUser`, `notifier` and
 * `pageTitle` are wrapped only when present now, because core acts on their presence.
 * @param initial - the config the editor is built from
 * @param latest - reads the host's current config
 */
export const bindLatestHooks = (
  initial: Partial<BlokAngularConfig>,
  latest: () => Partial<BlokAngularConfig>
): Partial<BlokAngularConfig> => ({
  onBeforePaste: (html): string | null => {
    const hook = latest().onBeforePaste;

    return hook === undefined ? html : hook(html);
  },
  onError: (...args): void => latest().onError?.(...args),
  onImageFailure: (...args): boolean | void => latest().onImageFailure?.(...args),
  ...(initial.resolveUser === undefined ? {} : {
    resolveUser: (id) => latest().resolveUser?.(id) ?? null,
  }),
  ...(initial.notifier === undefined ? {} : {
    // Falls back to the first one: core cannot return to its own notifier.
    notifier: (options): void => (latest().notifier ?? initial.notifier)?.(options),
  }),
  ...(initial.onReady === undefined ? {} : {
    onReady: (...args): void => latest().onReady?.(...args),
  }),
  // A falsy pageTitle stays as it is, since any object switches the title on.
  ...(!initial.pageTitle ? {} : {
    pageTitle: {
      ...(typeof initial.pageTitle === 'object' ? initial.pageTitle : {}),
      onChange: (...args): void => titleHooks(latest()).onChange?.(...args),
      onIconChange: (...args): void => titleHooks(latest()).onIconChange?.(...args),
      onCoverChange: (...args): void => titleHooks(latest()).onCoverChange?.(...args),
    },
  }),
  onThemeChange: (...args): void => latest().onThemeChange?.(...args),
  onContrastChange: (...args): void => latest().onContrastChange?.(...args),
});
