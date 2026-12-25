import { equalsOutputData } from '@bloklabs/core/adapters';
import type { Blok, OutputData } from '@/types';
import { buildSession, readCallbacks } from './build-session';
import { applyLive, readLive } from './config-sync';
import { removeContentBaseline } from './content-baseline-map';
import { createDocumentReader, type Document, type DocumentRead } from './document-reader';
import { removeHolder } from './holder-map';
import { createLeftBehind } from './left-behind';
import { toPlain } from './plain';
import { readBlokConfig, useBlokDefaults } from './provider';
import { removeRegistry } from './registry-map';
import type { Accessor } from './runtime-contract';
import { alreadyShown, queueRender, recordSave, type ReadConfig, type Session } from './session';
import { solid } from './solid-runtime';
import type { CreateBlokConfig } from './types';

/** The text is the same in every adapter. */
const collaborationDataIgnoredMessage = (doc?: string): string =>
  '[Blok] `data` is ignored while collaboration is on: the document lives on the sync service ' +
  'and is shared with everyone editing it, so replacing it from this editor would overwrite their work. ' +
  `To replace the whole document, call POST /sync/${doc ?? '{doc}'}/reset on your server — ` +
  'it reloads the document from your own document endpoint and every open editor picks it up. ' +
  'To change part of it, use the blocks API (insert/update/delete).';

const destroySession = ({ blok }: Session): void => {
  try {
    blok.destroy();
  } catch (error) {
    console.error('[Blok] Destroying the editor failed.', error);
  }
  removeHolder(blok);
  removeRegistry(blok);
  removeContentBaseline(blok);
};

/** Whether `data` is another document than the one this editor shows, or showed at its end. */
const isOtherDocument = ({ content, data: known }: Session, data: Document | undefined): boolean => {
  const { baseline, pending } = content;

  // Solid 1 tells about a new document before the new key, unless the host batches.
  if (pending !== undefined) {
    return data === undefined || baseline === undefined || !equalsOutputData(toPlain(data), baseline);
  }
  // One store can take another document in place, so there only the content tells.
  if (data === undefined || data === null || (data === known && !solid.isStore(data))) {
    return data !== known;
  }

  return !alreadyShown(content, toPlain(data));
};

/**
 * Create an editor and keep it in step with a config. Call it in a component
 * body, and show it with `BlokContent`.
 * @param config - reads the config
 * @param recreateKey - reads a key; when it changes, a new editor replaces the old one
 * @returns the editor. Null before it is ready and after it is destroyed.
 */
export const createBlok = (config: () => CreateBlokConfig, recreateKey?: () => unknown): Accessor<Blok | null> => {
  const defaults = useBlokDefaults();
  // Once per change, however many keys are read from it.
  const given = solid.memo(config);
  const current = solid.cell<Blok | null>(null);
  const state: {
    session: Session | null;
    isStarted: boolean;
    /** The host took the editor away for good. */
    isOver: boolean;
    key: unknown;
    /** Raised to cancel a build that has not begun. */
    ticket: number;
    /** The document that came with the newest key. */
    arrived: Document | undefined;
  } = { session: null, isStarted: false, isOver: false, key: undefined, ticket: 0, arrived: undefined };

  const read: ReadConfig = (key) => readBlokConfig(defaults(), given(), key);
  /**
   * `data` for a save that comes on its own time. The host may have nothing to
   * read by then, and its getter throws. Core drops the error, and the save with it.
   */
  const withData = <T>(use: (data: Document | undefined) => T, otherwise: T): T => {
    try {
      return solid.untrack(() => use(read('data')));
    } catch {
      return otherwise;
    }
  };
  const leftBehind = createLeftBehind(() => withData<Document | undefined>(toPlain, undefined));
  const live = solid.memo(() => readLive(read));
  const document = createDocumentReader(
    () => (current.get() === null ? undefined : read('data')),
    (raw) => raw === state.session?.content.lastEmitted
  );

  const isOutgoing = (session: Session, saved: OutputData): boolean => {
    if (state.session === session) {
      return !recordSave(session.content, saved);
    }
    // Back on the old document, its late save is news for the editor that shows it now.
    return !state.isOver && !Object.is(state.key, session.key) && withData((data) => isOtherDocument(session, data), false);
  };

  const onSaved = (session: Session, saved: OutputData): void => {
    if (isOutgoing(session, saved)) {
      leftBehind.expect(saved);
    }
  };

  const stop = (): void => {
    const { session } = state;

    state.ticket += 1;
    if (session !== null) {
      state.session = null;
      current.set(null);
      destroySession(session);
    }
  };

  const build = (): void => {
    const session = buildSession({
      read,
      keys: new Set([...Object.keys(defaults()), ...Object.keys(given())]),
      key: state.key,
      pickDocument: (data) => (data !== undefined && leftBehind.isReturn(data) ? state.arrived : data),
      onSaved,
    });
    const { blok } = session;

    state.session = session;
    blok.isReady.then(
      () => {
        if (state.session === session) {
          current.set(blok);
        }
      },
      () => {
        if (state.session === session) {
          stop();
        }
      }
    );
  };

  /** A step later: the last save of the old editor must be in the host's state when the new one reads it. */
  const start = (): void => {
    const { ticket } = state;

    queueMicrotask(() => {
      if (state.ticket !== ticket) {
        return;
      }
      solid.settle();
      if (state.ticket === ticket) {
        solid.untrack(build);
      }
    });
  };

  const replace = (key: unknown, data: Document | undefined): void => {
    leftBehind.forget();
    state.arrived = state.isStarted ? toPlain(data) : undefined;
    state.isStarted = true;
    state.key = key;
    stop();
    start();
  };

  const showDocument = (session: Session, next: DocumentRead): void => {
    // The effect runs for every key of the config, and a compare walks the document.
    if (next === session.document) {
      return;
    }
    const owner = session;
    const { raw } = next;

    owner.document = next;
    if (raw === undefined) {
      return;
    }
    const isOwnSave = raw === session.content.lastEmitted;
    const plain = next.plain === undefined && !isOwnSave ? toPlain(raw) : (next.plain ?? raw);

    if (leftBehind.isReturn(plain) || isOwnSave || alreadyShown(session.content, plain)) {
      return;
    }

    // Judged by the config the editor was built with: dropping the key later
    // does not end the session.
    if (session.collaboration === undefined) {
      queueRender(session, plain, () => state.session === session);
    } else if (!session.collaborationWarned) {
      owner.collaborationWarned = true;
      console.warn(collaborationDataIgnoredMessage(session.collaboration.doc));
    }
  };

  // One effect for all of it. Solid 1 runs effects in the order they subscribed,
  // so with more of them the last save of a document could reach the next `onSave`.
  solid.effect(
    () => ({
      key: recreateKey?.(),
      editor: current.get(),
      callbacks: readCallbacks(read),
      live: live(),
      data: read('data'),
      document: document(),
    }),
    (next) => {
      if (!state.isStarted || !Object.is(next.key, state.key)) {
        replace(next.key, next.data);

        return;
      }
      const { session } = state;

      if (session === null) {
        return;
      }
      session.callbacks = next.callbacks;
      session.tools = next.live.tools;
      session.data = next.data;
      if (next.editor === session.blok) {
        applyLive(session, next.live);
        showDocument(session, next.document);
      }
    }
  );
  // Not `onCleanup`: Solid 2 lets the host write no signal there, and the last save does.
  solid.effect(
    () => undefined,
    () => () => {
      state.isOver = true;
      leftBehind.forget();
      stop();
    }
  );

  return () => current.get();
};
