import { normalizeReadOnlyConfig } from '@bloklabs/core/adapters';
import type { LiveHandlers } from '@/types';
import { isPlainObject } from './copy-object';
import { LIVE_HANDLER_KEYS } from './live-callbacks';
import { sameConfig, toolConfigOf } from './live-tool-config';
import { snapshot, toPlain } from './plain';
import type { ReadConfig, Session } from './session';
import { isSolidTool, toolboxOf } from './tool-bridge';
import type { CreateBlokConfig } from './types';

type Plain<K extends keyof CreateBlokConfig> = CreateBlokConfig[K];

/** The live part of a config, copied: a host that edits its own objects in place does not change it. */
export interface LiveValues {
  readOnly: { enabled: boolean; hideControls: boolean; hasOptions: boolean };
  hideToolbar: Plain<'hideToolbar'>;
  toolbarPosition: Plain<'toolbarPosition'>;
  inlineToolbar: Plain<'inlineToolbar'>;
  theme: Plain<'theme'>;
  contrast: Plain<'contrast'>;
  width: Plain<'width'>;
  placeholder: Plain<'placeholder'>;
  autofocus: Plain<'autofocus'>;
  tokens: Record<string, string> | undefined;
  i18n: Plain<'i18n'>;
  /** The host's own entries. A Solid tool builds its toolbox from them. */
  tools: Record<string, unknown>;
  /** The options of each Solid tool. */
  toolConfigs: Map<string, Record<string, unknown>>;
  toolboxes: Map<string, unknown>;
  /** Core acts on the presence of these, so only that is live. */
  handlers: ReadonlySet<keyof LiveHandlers>;
}

/** Reads and copies, nothing else: Solid 2 runs it on a server too. */
export const readLive = (read: ReadConfig): LiveValues => {
  const readOnly = read('readOnly');
  const { enabled, hideControls } = normalizeReadOnlyConfig(readOnly);
  const given: unknown = read('tools');
  const tools = isPlainObject(given) ? given : {};
  const entries = Object.entries(tools);

  return {
    readOnly: { enabled, hideControls, hasOptions: typeof readOnly === 'object' && readOnly !== null },
    hideToolbar: read('hideToolbar'),
    toolbarPosition: read('toolbarPosition'),
    inlineToolbar: snapshot(read('inlineToolbar')),
    theme: read('theme'),
    contrast: read('contrast'),
    width: read('width'),
    placeholder: read('placeholder'),
    autofocus: read('autofocus'),
    tokens: snapshot(read('style')?.tokens),
    i18n: snapshot(read('i18n')),
    tools,
    toolConfigs: new Map(
      entries.filter(([, entry]) => isSolidTool(entry)).map(([name, entry]) => [name, toPlain(toolConfigOf(entry))])
    ),
    toolboxes: new Map(entries.map(([name, entry]) => [name, toPlain(toolboxOf(entry))])),
    handlers: new Set(LIVE_HANDLER_KEYS.filter((key) => read(key) !== undefined)),
  };
};

const applyReadOnly = (session: Session, { readOnly }: LiveValues): unknown => {
  const { blok, applied } = session;
  const { enabled, hideControls, hasOptions } = readOnly;
  const before = applied.readOnly;

  if (enabled === before.enabled && hideControls === before.hideControls) {
    return undefined;
  }
  applied.readOnly = readOnly;

  // Core keeps the last `hideControls` it got, so a plain `true` must reset it.
  return hasOptions || before.hideControls ? blok.readOnly.set(enabled, { hideControls }) : blok.readOnly.set(enabled);
};

const applyI18n = (session: Session, { i18n }: LiveValues): unknown => {
  const { blok, applied } = session;
  const hadDirection = applied.i18n?.direction !== undefined;

  if ((i18n === undefined && !hadDirection) || sameConfig(i18n, applied.i18n)) {
    return undefined;
  }
  applied.i18n = i18n;

  const { locale, messages, direction } = i18n ?? {};
  // A dropped direction must be cleared, or the editor keeps the old one.
  const nextDirection = direction ?? (hadDirection ? null : undefined);

  return blok.i18n.update({
    ...(locale === undefined ? {} : { locale }),
    ...(messages === undefined ? {} : { messages }),
    ...(nextDirection === undefined ? {} : { direction: nextDirection }),
  });
};

/** Give the changed options of each Solid tool to its mounted blocks. */
const applyToolConfigs = ({ registry, applied }: Session, { toolConfigs }: LiveValues): void =>
  toolConfigs.forEach((config, name) => {
    const before = applied.toolConfigs.get(name);

    if (before === undefined || !sameConfig(config, before)) {
      applied.toolConfigs.set(name, config);
      registry.setToolConfig(name, config);
    }
  });

const applyToolboxes = ({ blok, applied, resolveToolbox }: Session, { toolboxes, tools }: LiveValues): void =>
  toolboxes.forEach((setting, name) => {
    // Only a tool the editor was built with can change.
    if (applied.toolboxes.has(name) && !sameConfig(setting, applied.toolboxes.get(name))) {
      applied.toolboxes.set(name, setting);
      blok.tools.update(name, { toolbox: resolveToolbox(name, tools[name], setting) as never });
    }
  });

/** Only presence is pushed: each wrapper already calls the current handler of the host. */
const applyHandlers = (session: Session, next: LiveValues): void => {
  const { blok, applied, handlers } = session;
  const changed = LIVE_HANDLER_KEYS.filter((key) => next.handlers.has(key) !== applied.handlers.has(key));

  if (changed.length === 0) {
    return;
  }
  applied.handlers = next.handlers;
  const diff: LiveHandlers = Object.fromEntries(
    changed.map((key) => [key, next.handlers.has(key) ? handlers[key] : undefined])
  );

  blok.handlers.set(diff);
};

type SimpleKey = 'toolbarPosition' | 'theme' | 'contrast' | 'width' | 'placeholder';

/**
 * Push a value that changed. A value that was taken away goes back to `coreDefault`.
 * Without one the editor keeps what it has.
 */
const applyValue = <K extends SimpleKey>(
  session: Session,
  next: LiveValues,
  key: K,
  set: (value: NonNullable<LiveValues[K]>) => unknown,
  coreDefault?: NonNullable<LiveValues[K]>
): unknown => {
  const { applied } = session;
  const value = next[key];
  const toSend = value ?? coreDefault;

  if (Object.is(value ?? undefined, applied[key] ?? undefined)) {
    return undefined;
  }
  applied[key] = value;

  return toSend === undefined || toSend === null ? undefined : set(toSend);
};

const STEPS: Record<string, (session: Session, next: LiveValues) => unknown> = {
  readOnly: applyReadOnly,
  hideToolbar: (session, { hideToolbar }) => {
    const { blok, applied } = session;

    if (hideToolbar === applied.hideToolbar) {
      return;
    }
    applied.hideToolbar = hideToolbar;
    // A dropped key shows the toolbar again.
    blok.toolbar.setHidden(hideToolbar ?? false);
  },
  toolbarPosition: (session, next) =>
    applyValue(session, next, 'toolbarPosition', (value) => session.blok.toolbar.setPosition(value), 'left'),
  theme: (session, next) => applyValue(session, next, 'theme', (value) => session.blok.theme.set(value), 'auto'),
  contrast: (session, next) => applyValue(session, next, 'contrast', (value) => session.blok.contrast.set(value), 'auto'),
  width: (session, next) => applyValue(session, next, 'width', (value) => session.blok.width.set(value), 'narrow'),
  // `false` is a value here: it clears the placeholder. No default: core cannot bring its own hint back.
  placeholder: (session, next) => applyValue(session, next, 'placeholder', (value) => session.blok.placeholder.set(value)),
  autofocus: (session, { autofocus }) => {
    const { blok, applied } = session;
    const turnsOn = autofocus === true && applied.autofocus !== true;

    applied.autofocus = autofocus;
    if (turnsOn) {
      blok.focus();
    }
  },
  style: (session, { tokens }) => {
    const { blok, applied } = session;

    if (!sameConfig(tokens, applied.tokens)) {
      applied.tokens = tokens;
      blok.tokens.set({ ...tokens });
    }
  },
  i18n: applyI18n,
  inlineToolbar: (session, { inlineToolbar }) => {
    const { blok, applied } = session;

    if (!sameConfig(inlineToolbar, applied.inlineToolbar)) {
      applied.inlineToolbar = inlineToolbar;
      blok.tools.setInlineToolbar(inlineToolbar ?? true);
    }
  },
  tools: (session, next) => {
    applyToolConfigs(session, next);
    applyToolboxes(session, next);
  },
  callbacks: applyHandlers,
};

/** Give a ready editor what changed since the last time, or since it was built. */
export const applyLive = (session: Session, next: LiveValues): void =>
  Object.entries(STEPS).forEach(([name, step]) => {
    const report = (error: unknown): void => console.error(`[Blok] Applying \`${name}\` failed.`, error);

    // An error that leaves an effect stops every root of Solid 2 on the page.
    try {
      void Promise.resolve(step(session, next)).catch(report);
    } catch (error) {
      report(error);
    }
  });
