import type { UseBlokConfig } from './types';

/**
 * Keys that belong to the editor config (consumed by `useBlok`). Any prop on
 * `BlokEditor` whose key is NOT in this set is treated as a container div
 * attribute and spread onto the underlying element (mirrors `BlokContent`).
 *
 * Keep in sync with `UseBlokConfig`. The two compile-time guards below fail the
 * `yarn lint:types` typecheck if this list drifts.
 */
export const USE_BLOK_CONFIG_KEYS = [
  'autofocus',
  'defaultBlock',
  'dataModel',
  'placeholder',
  'sanitizer',
  'hideToolbar',
  'toolbarPosition',
  'maxHistoryLength',
  'historyDebounceTime',
  'newGroupDelay',
  'globalUndoRedo',
  'tools',
  'data',
  'minHeight',
  'loader',
  'logLevel',
  'readOnly',
  'i18n',
  'link',
  'linkPaste',
  'onBeforePaste',
  'onReady',
  'onChange',
  'onSave',
  'onSaveWithKey',
  'onError',
  'onImageFailure',
  'onEnter',
  'onSubmit',
  'onBeforeRender',
  'onAfterRender',
  'inlineToolbar',
  'inlineEmoji',
  'recentBlocks',
  'find',
  'tunes',
  'style',
  'theme',
  'onThemeChange',
  'contrast',
  'onContrastChange',
  'scrollToBlock',
  'user',
  'resolveUser',
  'people',
  'dates',
  'notifierPosition',
  'notifier',
  'width',
  'migrations',
  'uploader',
  'media',
  'server',
  'ticket',
  'persistence',
  'collaboration',
  'documentId',
  'tabSync',
  'captureClicksBelowEditor',
  'pageTitle',
  'agent',
] as const satisfies readonly (keyof UseBlokConfig)[];

/**
 * Compile error if a `UseBlokConfig` key is missing from the list above.
 * (`satisfies` only proves each entry is a valid key; this proves coverage.)
 */
type _MissingConfigKey = Exclude<keyof UseBlokConfig, (typeof USE_BLOK_CONFIG_KEYS)[number]>;
const _exhaustive: _MissingConfigKey extends never ? true : never = true;
