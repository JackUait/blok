import { createEmittedEchoWindow, deepEqual, equalsOutputData, toRenderableData } from '@bloklabs/core/adapters';
import type { Blok, LiveHandlers, OutputData } from '@/types';
import type { BlockRegistry } from './block-registry';
import type { LiveValues } from './config-sync';
import type { Document, DocumentRead } from './document-reader';
import { snapshot } from './plain';
import type { ResolveToolbox } from './tool-bridge';
import type { CreateBlokConfig } from './types';

export type ReadConfig = <K extends keyof CreateBlokConfig>(key: K) => CreateBlokConfig[K];

/** What the document of one editor looks like now, and what it was built with. */
export interface ContentState {
  /**
   * What the editor shows. A copy, so a host that edits its own document in
   * place does not change it. Undefined means nothing recorded yet.
   */
  baseline: Document | undefined;
  /** What a render that has not finished will show. */
  pending: Document | undefined;
  /** The last object given to `onSave`, to skip its echo without a compare. */
  lastEmitted: unknown;
  readonly echo: ReturnType<typeof createEmittedEchoWindow>;
  chain: Promise<void>;
}

/**
 * Everything the adapter remembers about one editor. A recreated editor starts
 * with a new one: state shared between editors made the new one skip real data.
 */
export interface Session {
  readonly blok: Blok;
  /** The `recreateKey` it was built with. */
  readonly key: unknown;
  readonly registry: BlockRegistry;
  readonly handlers: Required<LiveHandlers>;
  readonly resolveToolbox: ResolveToolbox;
  readonly collaboration: CreateBlokConfig['collaboration'];
  readonly content: ContentState;
  /** What core has. */
  readonly applied: LiveValues;
  /** The newest callbacks and tools of the host. Nobody writes them after the editor is replaced, so its last save goes to its own document. */
  callbacks: Partial<CreateBlokConfig>;
  tools: Record<string, unknown>;
  /** The newest `data`, as the host gave it. */
  data: Document | undefined;
  /** The document that was compared last. */
  document: DocumentRead | null;
  collaborationWarned: boolean;
}

export const createContentState = (built: Document | undefined): ContentState => ({
  baseline: snapshot(built),
  pending: undefined,
  lastEmitted: undefined,
  echo: createEmittedEchoWindow(),
  chain: Promise.resolve(),
});

/** Record content the editor shows that did not come from its own typing. */
export const takeOver = (content: ContentState, shown: Document): void => {
  const state = content;

  state.echo.clear();
  state.lastEmitted = undefined;
  state.pending = undefined;
  state.baseline = snapshot(shown);
};

/**
 * Record a document the editor gave to `onSave`.
 * @returns false for the last save of a document that another one is replacing
 */
export const recordSave = (content: ContentState, saved: OutputData): boolean => {
  const state = content;
  const { baseline, pending } = state;

  // Core saves the outgoing document right before it renders the new one. The
  // waiting render can also be the way back to that very document: then the save
  // is news about it, and must be drawn when the host hands it back.
  if (pending !== undefined && !equalsOutputData(saved, pending)) {
    return baseline !== undefined && equalsOutputData(pending, baseline);
  }

  const copy = snapshot(saved);

  state.baseline = copy;
  state.lastEmitted = saved;
  state.echo.record(copy);

  return true;
};

/** Whether the editor already shows `next`, or will. */
export const alreadyShown = (content: ContentState, next: Document): boolean => {
  const { baseline, pending, echo } = content;

  // While another render runs, the baseline and old saves describe what is going away.
  if (pending !== undefined) {
    return equalsOutputData(next, pending);
  }

  // `deepEqual` first: a save that came back is usually equal as it is, and this is the fast compare.
  return (baseline !== undefined && (deepEqual(next, baseline) || equalsOutputData(next, baseline))) || echo.matches(next);
};

/**
 * Render `next` after the renders already queued.
 * @param session - the editor to render into
 * @param next - the document, free of store proxies
 * @param isLive - false once the editor was replaced or destroyed
 */
export const queueRender = (session: Session, next: Document, isLive: () => boolean): void => {
  const { blok, content } = session;
  const copy = snapshot(next);

  content.echo.clear();
  content.lastEmitted = undefined;
  content.pending = copy;
  content.chain = content.chain.then(async () => {
    if (!isLive()) {
      return;
    }

    try {
      await blok.render(toRenderableData(next));
      content.baseline = copy;
    } catch (error) {
      // The baseline stays on the last good content, so the same data can be tried again.
      console.error('[Blok] Rendering `data` failed.', error);
    }

    if (content.pending === copy) {
      content.pending = undefined;
    }
  });
};
