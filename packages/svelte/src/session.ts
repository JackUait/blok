import { createEmittedEchoWindow, equalsOutputData, toRenderableData } from '@bloklabs/core/adapters';
import type { Blok, LiveHandlers, LooseOutputData, OutputData } from '@/types';
import type { BlockPortalRegistry } from './block-portal-registry.svelte.js';
import { snapshot } from './plain.svelte.js';
import type { UseBlokConfig } from './types.js';
import type { ResolveToolbox } from './tool-bridge.js';

type Document = OutputData | LooseOutputData | null;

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

/** What core uses for an option that has no value. */
export const CORE_DEFAULTS = {
  hideToolbar: false,
  toolbarPosition: 'left',
  theme: 'auto',
  contrast: 'auto',
  width: 'narrow',
  placeholder: undefined,
} as const satisfies Partial<UseBlokConfig>;

export type ResettableOption = keyof typeof CORE_DEFAULTS;

export const RESETTABLE_OPTIONS = Object.keys(CORE_DEFAULTS) as ResettableOption[];

/**
 * Everything the adapter remembers about one editor. A recreated editor starts
 * with a new one: state shared between editors made the new one skip real data.
 */
export interface Session {
  readonly blok: Blok;
  /** End the editor. Its last save still reaches the callbacks it had. */
  destroy(): void;
  readonly registry: BlockPortalRegistry;
  readonly handlers: Required<LiveHandlers>;
  readonly resolveToolbox: ResolveToolbox;
  readonly collaboration: UseBlokConfig['collaboration'];
  readonly content: ContentState;
  collaborationWarned: boolean;
  /** The presence of each live handler, as core has it. */
  readonly presence: Map<keyof LiveHandlers, boolean>;
  tokens: Record<string, string> | undefined;
  i18n: UseBlokConfig['i18n'];
  inlineToolbar: UseBlokConfig['inlineToolbar'];
  hidesControls: boolean;
  /** The options with a default in core that have a value now. */
  readonly sentOptions: Set<ResettableOption>;
  readonly toolboxes: Map<string, unknown>;
  readonly toolConfigs: Map<string, Record<string, unknown>>;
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
 * @returns false for the last save of a document that `data` is replacing
 */
export const recordSave = (content: ContentState, saved: OutputData): boolean => {
  const state = content;

  // Core saves the outgoing document right before it renders the new one.
  if (state.pending !== undefined && !equalsOutputData(saved, state.pending)) {
    return false;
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

  return (baseline !== undefined && equalsOutputData(next, baseline)) || echo.matches(next);
};

/**
 * Render `next` after the renders already queued.
 * @param session - the editor to render into
 * @param next - the document, free of `$state` proxies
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
