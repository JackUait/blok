import type { CarriedHistory } from '../shared/agent/document-session';
import type { DocSnapshot } from '../shared/agent/snapshot';

type Step = DocSnapshot | 'other';

/** One state of a document with its undo steps. Never changed: a write makes another state. */
export interface DocumentState {
  document: DocSnapshot;
  past: readonly Step[];
  future: readonly Step[];
  lost: boolean;
  /** Whether the host holds this document as `document.outputText()` gives it: a loaded one may be repaired. */
  hostHasText: boolean;
  /** Whether loading changed no id, parent or children: only then a change of the host's document fits this one. */
  linksAsSent: boolean;
  /** The state this one was made from. Once this one is asked for, the host is done with that one. */
  madeFrom?: string;
}

/** A state as the engine keeps it. */
interface KeptDocument extends DocumentState {
  /** Characters of the document and of what its steps alone hold, without the document's Markdown: see keptSize. */
  size: number;
  /** Characters of the document that the state it was made from has not. Only while that one is kept too. */
  added?: number;
}

/** What a step holds that the state next to it does not. The number is right only beside that neighbor. */
const stepSizes = new WeakMap<DocSnapshot, { beside: DocSnapshot; size: number }>();

const sizeOfStep = (step: DocSnapshot, beside: DocSnapshot): number => {
  const known = stepSizes.get(step);

  if (known?.beside === beside) {
    return known.size;
  }
  const size = step.sizeBeside(beside) + step.markdownSize(beside);

  stepSizes.set(step, { beside, size });

  return size;
};

const sizeOf = ({ document, past, future }: DocumentState): number => {
  // An export adds Markdown to the current document alone, so its size as a step is measured again.
  stepSizes.delete(document);
  const sizeOfSteps = (steps: readonly Step[]): number => steps.filter(step => step !== 'other')
    .reduce((sum, step, index, all) => sum + sizeOfStep(step, all[index + 1] ?? document), 0);

  return document.outputText().length + sizeOfSteps(past) + sizeOfSteps(future);
};

/** A step as the host already holds it: by its place in the lists it has, or the document before the call. */
type StepName = 'before' | 'other' | { past: number } | { future: number };

export interface StepNames { past: StepName[]; future: StepName[]; lost?: true }

/** How much an engine keeps, whatever number of handles it serves. The state used last always stays. */
export const KEPT_DOCUMENT_LIMITS = { states: 8, size: 8 * 1024 * 1024 } as const;

const kept = new Map<string, KeptDocument>();

/** Drops a state. What was made from it now holds the shared blocks alone. */
const drop = (key: string): void => {
  if (kept.delete(key)) {
    [...kept.values()].filter(({ madeFrom }) => madeFrom === key).forEach(state => Object.assign(state, { added: undefined }));
  }
};

export const keptDocument = (key: string): KeptDocument | undefined => {
  const state = kept.get(key);

  if (state !== undefined) {
    kept.delete(key);
    kept.set(key, state);
    if (state.madeFrom !== undefined) {
      drop(state.madeFrom);
    }
  }

  return state;
};

/** What keeping a state costs, roughly, in characters. An export makes no new state, so its Markdown is counted at each look. */
export const keptSize = ({ size, document }: KeptDocument): number => size + document.markdownSize();

/** What the state costs the engine: blocks and Markdown it shares with the state it was made from count once. */
const keptCost = (state: KeptDocument): number => {
  const { added, document, madeFrom } = state;
  const base = added === undefined || madeFrom === undefined ? undefined : kept.get(madeFrom);

  return added === undefined || base === undefined ? keptSize(state) : added + document.markdownSize(base.document);
};

/** The states kept now, oldest first. Looking at them is no use of them. */
export const keptStates = (): readonly KeptDocument[] => [...kept.values()];

export const totalCost = (): number => keptStates().reduce((sum, state) => sum + keptCost(state), 0);

/** Holds the limit. Also for after a call, which may have added Markdown. */
export const dropOldDocuments = (): void => {
  while (kept.size > 1 && (kept.size > KEPT_DOCUMENT_LIMITS.states || totalCost() > KEPT_DOCUMENT_LIMITS.size)) {
    const [oldest] = kept.keys();

    drop(oldest);
  }
};

const keepWithSize = (key: string, state: DocumentState, stateSize: number, added?: number): KeptDocument => {
  const entry: KeptDocument = { ...state, size: stateSize, added };

  drop(key);
  kept.set(key, entry);
  dropOldDocuments();

  return entry;
};

export const keepDocument = (key: string, state: DocumentState): KeptDocument => keepWithSize(key, state, sizeOf(state));

/** Keeps what a call on a room left. The room holds the steps, so only the document can be more than `before` has. */
export const keepAfter = (key: string, state: DocumentState, before: DocSnapshot): KeptDocument =>
  keepWithSize(key, state, sizeOf(state), state.document.sizeBeside(before));

/** Keeps a document as a call brought it. The call's length stands for its size, since a count would write all its text. */
export const keepLoaded = (key: string, state: DocumentState, callSize: number): KeptDocument => keepWithSize(key, state, callSize);

/** Keeps `before` with other people's edits and no steps. Counted by what differs, since the text of all of it is not needed. */
export const keepChanged = (key: string, state: DocumentState, before: KeptDocument): KeptDocument => {
  if (before.past.length > 0 || before.future.length > 0) {
    return keepDocument(key, state);
  }

  const added = state.document.sizeBeside(before.document);

  return keepWithSize(key, state, before.size + added - before.document.sizeBeside(state.document), added);
};

/** The state `from` after a batch that wrote only another document: the host added an 'other' step itself. */
export const withOtherStep = (from: string, key: string): DocumentState | undefined => {
  const state = kept.get(from);

  if (state === undefined) {
    return undefined;
  }

  // The step holds nothing, so the size stays.
  return keepWithSize(key, { ...state, past: [...state.past, 'other'], madeFrom: from }, state.size);
};

const same = (left: readonly Step[], right: readonly Step[]): boolean =>
  left.length === right.length && left.every((step, index) => step === right[index]);

export const isSameState = (before: DocumentState, after: Pick<DocumentState, 'document' | 'past' | 'future'>): boolean =>
  before.document === after.document && same(before.past, after.past) && same(before.future, after.future);

/** The steps after a call, named by what the host held before it. */
export const nameSteps = (before: DocumentState, after: Pick<DocumentState, 'past' | 'future' | 'lost'>): StepNames => {
  const nameOf = (step: Step): StepName => {
    if (step === 'other') {
      return 'other';
    }
    if (step === before.document) {
      return 'before';
    }
    const past = before.past.indexOf(step);

    if (past >= 0) {
      return { past };
    }
    const future = before.future.indexOf(step);

    if (future < 0) {
      throw new Error('A step of the session is no document the host had.');
    }

    return { future };
  };

  return { past: after.past.map(nameOf), future: after.future.map(nameOf), ...(after.lost && { lost: true as const }) };
};

export const historyOf = (state: DocumentState): CarriedHistory<DocSnapshot> => ({
  past: [...state.past], future: [...state.future], ...(state.lost && { lost: true }),
});
