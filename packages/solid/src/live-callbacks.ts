import type { LiveHandlers, TitleConfig } from '@/types';
import type { CreateBlokConfig, SaveInfo } from './types';

type ReadConfig = <K extends keyof CreateBlokConfig>(key: K) => CreateBlokConfig[K];
type Args<K extends keyof CreateBlokConfig> = Parameters<Extract<NonNullable<CreateBlokConfig[K]>, (...args: never[]) => unknown>>;

/** Core acts on the presence of these, so an absent one must stay absent. */
export const LIVE_HANDLER_KEYS = [
  'onChange',
  'onSave',
  'onEnter',
  'onSubmit',
  'onBeforeRender',
  'onAfterRender',
] as const satisfies readonly (keyof LiveHandlers)[];

/** Every config key that carries a callback. */
export const CALLBACK_KEYS = [
  ...LIVE_HANDLER_KEYS,
  'onReady',
  'onError',
  'onImageFailure',
  'onBeforePaste',
  'onThemeChange',
  'onContrastChange',
  'resolveUser',
  'notifier',
  'pageTitle',
] as const satisfies readonly (keyof CreateBlokConfig)[];

/** The six callbacks `editor.handlers.set` can swap. Each calls the host's current one. */
export const createHandlers = (read: ReadConfig, saveInfo: SaveInfo): Required<LiveHandlers> => ({
  onChange: (...args: Args<'onChange'>) => read('onChange')?.(...args),
  onSave: (data, api) => read('onSave')?.(data, api, saveInfo),
  // The return value tells core that the host handled the key.
  onEnter: (...args: Args<'onEnter'>) => read('onEnter')?.(...args),
  onSubmit: (...args: Args<'onSubmit'>) => read('onSubmit')?.(...args),
  onBeforeRender: (...args: Args<'onBeforeRender'>) => read('onBeforeRender')?.(...args) ?? args[0],
  onAfterRender: (...args: Args<'onAfterRender'>) => read('onAfterRender')?.(...args),
});

const createTitleConfig = (read: ReadConfig): TitleConfig => {
  const latest = (): TitleConfig => {
    const title = read('pageTitle');

    return typeof title === 'object' && title !== null ? title : {};
  };

  return {
    onChange: (...args) => latest().onChange?.(...args),
    onIconChange: (...args) => latest().onIconChange?.(...args),
    onCoverChange: (...args) => latest().onCoverChange?.(...args),
  };
};

/**
 * The callbacks core takes once, at construction. Most are always wired, so one
 * the host adds later still runs. `resolveUser` and `notifier` turn a core
 * default off, so they are wired only when set at mount.
 * @param read - reads the host's current config
 * @param built - the config the editor is built with
 */
export const createFixedCallbacks = (read: ReadConfig, built: CreateBlokConfig): Omit<CreateBlokConfig, 'onSave'> => {
  const { resolveUser, notifier, pageTitle } = built;

  return {
    onReady: (...args: Args<'onReady'>) => read('onReady')?.(...args),
    onError: (...args: Args<'onError'>) => read('onError')?.(...args),
    onImageFailure: (...args: Args<'onImageFailure'>) => read('onImageFailure')?.(...args),
    onBeforePaste: (html) => {
      const handler = read('onBeforePaste');

      return handler === undefined ? html : handler(html);
    },
    onThemeChange: (...args) => read('onThemeChange')?.(...args),
    onContrastChange: (...args) => read('onContrastChange')?.(...args),
    ...(resolveUser === undefined ? {} : { resolveUser: (id) => (read('resolveUser') ?? resolveUser)(id) }),
    ...(notifier === undefined ? {} : { notifier: (options) => (read('notifier') ?? notifier)(options) }),
    // Any object switches the title on, so a falsy value must stay as it is.
    ...(pageTitle ? { pageTitle: { ...(typeof pageTitle === 'object' ? pageTitle : {}), ...createTitleConfig(read) } } : {}),
  };
};
