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
  /** The state this one was made from. Once this one is asked for, the host is done with that one. */
  madeFrom?: string;
  /** Characters of the document and of what its steps alone hold: what keeping them costs, roughly. */
  size: number;
}

const stepSizes = new WeakMap<DocSnapshot, number>();

/** Loaded steps share nothing. Each one counts for an even part of the call that brought them, which needs no text of them. */
export const countLoadedSteps = (steps: readonly Step[], callSize: number): void => {
  steps.forEach(step => step !== 'other' && stepSizes.set(step, callSize / (steps.length + 1)));
};

/** Characters of the document and of the blocks that each step holds and the state next to it does not. */
export const sizeWithSteps = ({ document, past, future }: Pick<DocumentState, 'document' | 'past' | 'future'>): number => {
  const stepsSize = (steps: readonly Step[]): number => steps.filter(step => step !== 'other').reduce((sum, step, index, all) => {
    const size = stepSizes.get(step) ?? step.sizeBeside(all[index + 1] ?? document);

    stepSizes.set(step, size);

    return sum + size;
  }, 0);

  return document.outputText().length + stepsSize(past) + stepsSize(future);
};

/** A step as the host already holds it: by its place in the lists it has, or the document before the call. */
type StepName = 'before' | 'other' | { past: number } | { future: number };

export interface StepNames { past: StepName[]; future: StepName[]; lost?: true }

/** How much an engine keeps, whatever number of handles it serves. The state used last always stays. */
export const KEPT_DOCUMENT_LIMITS = { states: 8, size: 8 * 1024 * 1024 } as const;

const kept = new Map<string, DocumentState>();

export const keptDocument = (key: string): DocumentState | undefined => {
  const state = kept.get(key);

  if (state !== undefined) {
    kept.delete(key);
    kept.set(key, state);
    if (state.madeFrom !== undefined) {
      kept.delete(state.madeFrom);
    }
  }

  return state;
};

export const keepDocument = (key: string, state: DocumentState): void => {
  kept.delete(key);
  kept.set(key, state);
  const size = (): number => [...kept.values()].reduce((sum, item) => sum + item.size, 0);

  while (kept.size > 1 && (kept.size > KEPT_DOCUMENT_LIMITS.states || size() > KEPT_DOCUMENT_LIMITS.size)) {
    const [oldest] = kept.keys();

    kept.delete(oldest);
  }
};

/** The state `from` after a batch that wrote only another document: the host added an 'other' step itself. */
export const withOtherStep = (from: string, key: string): DocumentState | undefined => {
  const state = kept.get(from);

  if (state === undefined) {
    return undefined;
  }
  const after: DocumentState = { ...state, past: [...state.past, 'other'], madeFrom: from };

  keepDocument(key, after);

  return after;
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
