/**
 * A paste event a tool dispatches to finish the user's paste (the table hands
 * the content around a pasted grid to the editor's paste handling). It is
 * part of that gesture, not a new one, and the tool waits for it to settle.
 */
const continuations = new WeakMap<Event, Promise<void> | null>();

/**
 * Sent on a tool's element when a paste that waited is about to land, so it is
 * an undo step of its own and not part of what was typed meanwhile.
 */
export const LATE_PASTE_EVENT = 'blok-late-paste';

/** Asks the editor's paste handling to do the waiting of a paste a tool will finish later. */
export const PREPARE_PASTE_EVENT = 'blok-prepare-paste';

/** The detail of {@link PREPARE_PASTE_EVENT}: `content` by type goes in, the rest comes back. */
export interface PastePreparation {
  content: Record<string, string>;
  /** What the continuation must carry, so its paste finds the waiting done. */
  clipboard?: DataTransfer;
  /** Settles when the waiting is over and never rejects. Absent when there is nothing to wait for. */
  waiting?: Promise<void>;
}

/**
 * Do the waiting of a continuation before the tool changes anything: the code
 * it needs and the host's answers.
 * @param target - the element the paste is made in
 * @param content - what the continuation will paste, by type
 */
export const preparePaste = (target: HTMLElement, content: Record<string, string>): PastePreparation => {
  const detail: PastePreparation = { content };

  target.dispatchEvent(new CustomEvent(PREPARE_PASTE_EVENT, { bubbles: true, detail }));

  return detail;
};

/**
 * Mark a paste event as the continuation of the current paste gesture.
 * @param event - the paste event about to be dispatched
 */
export const markPasteContinuation = (event: Event): void => {
  continuations.set(event, null);
};

/**
 * @param event - a paste event
 * @returns whether the event continues the current paste gesture
 */
export const isPasteContinuation = (event: Event): boolean => continuations.has(event);

/**
 * Record the paste handling of a marked event. Unmarked events are ignored.
 * @param event - the paste event being handled
 * @param handling - resolves when the paste has landed
 */
export const recordPasteHandling = (event: Event, handling: Promise<void>): void => {
  if (continuations.has(event)) {
    continuations.set(event, handling);
  }
};

/**
 * @param event - a marked paste event, after its dispatch
 * @returns resolves when its paste has landed, at once when nothing handled it
 */
export const pasteContinuationSettled = (event: Event): Promise<void> =>
  continuations.get(event) ?? Promise.resolve();
