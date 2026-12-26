import { Blok as BlokRuntime } from '@bloklabs/core';
import type { Blok, OutputData } from '@/types';
import { createBlockRegistry } from './block-registry';
import { readLive } from './config-sync';
import { setContentBaseline } from './content-baseline-map';
import type { Document } from './document-reader';
import { setHolder } from './holder-map';
import { CALLBACK_KEYS, createFixedCallbacks, createHandlers, LIVE_HANDLER_KEYS } from './live-callbacks';
import { bindLiveToolConfigFunctions } from './live-tool-config';
import { toPlain } from './plain';
import { setRegistry } from './registry-map';
import { createContentState, takeOver, type ReadConfig, type Session } from './session';
import { createPortalToolboxes, injectRegistry } from './tool-bridge';
import type { CreateBlokConfig } from './types';

/** Tracked, when it is called in the `read` half of an effect. */
export const readCallbacks = (read: ReadConfig): Partial<CreateBlokConfig> =>
  Object.fromEntries(CALLBACK_KEYS.map((key) => [key, read(key)]));

interface BuildOptions {
  read: ReadConfig;
  /** Every key the host or its defaults set. */
  keys: Iterable<string>;
  key: unknown;
  /** The document to build with, from the one in the config. */
  pickDocument(given: Document | undefined): Document | undefined;
  /** Runs before the host gets the save. */
  onSaved(session: Session, data: OutputData): void;
}

const readBuildConfig = ({ read, keys, pickDocument }: BuildOptions): CreateBlokConfig => {
  const entries = [...keys]
    .filter((key) => key !== 'holder')
    .map((key): [string, unknown] => [
      key,
      key === 'data' ? pickDocument(toPlain(read('data'))) : toPlain<unknown>(read(key as keyof CreateBlokConfig)),
    ]);

  return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
};

/** Build an editor from the config as it is now. Call it untracked, and never inside an effect: Solid 2 makes no roots there. */
export const buildSession = (options: BuildOptions): Session => {
  const { read, key, onSaved } = options;
  const built = readBuildConfig(options);
  const applied = readLive(read);
  const holder = document.createElement('div');
  const registry = createBlockRegistry();
  const resolveToolbox = createPortalToolboxes(registry);
  const content = createContentState(built.data);
  const newest: Pick<Session, 'callbacks' | 'tools'> = { callbacks: readCallbacks(read), tools: applied.tools };

  const readCallback: ReadConfig = (name) => (newest.callbacks as CreateBlokConfig)[name];
  const handlers = createHandlers(readCallback, { recreateKey: key });
  const deliverSave = handlers.onSave;

  handlers.onSave = (data, api): void => {
    onSaved(session, data);
    deliverSave(data, api);
  };

  // Core takes no width in its config.
  applied.width = undefined;
  applied.toolConfigs.forEach((config, name) => registry.setToolConfig(name, config));

  const tools = injectRegistry(
    bindLiveToolConfigFunctions(toPlain(applied.tools), () => newest.tools) as Record<string, unknown>,
    registry,
    resolveToolbox
  );
  const { onSave: _onSave, ...forCore } = built;
  const blok: Blok = new BlokRuntime({
    ...forCore,
    ...createFixedCallbacks(readCallback, built),
    ...Object.fromEntries(LIVE_HANDLER_KEYS.map((name) => [name, applied.handlers.has(name) ? handlers[name] : undefined])),
    ...(built.tools === undefined ? {} : { tools: tools as CreateBlokConfig['tools'] }),
    holder,
  });
  const session: Session = Object.assign(newest, {
    blok,
    key,
    registry,
    handlers,
    resolveToolbox,
    collaboration: built.collaboration,
    content,
    applied,
    data: read('data'),
    document: null,
    collaborationWarned: false,
  });

  setHolder(blok, holder);
  setRegistry(blok, registry);
  setContentBaseline(blok, { markRendered: (shown) => takeOver(content, shown) });

  return session;
};
