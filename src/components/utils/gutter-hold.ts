/** A tool's own drag hides the + and ⋮⋮ of every editor on the page, as Notion does. */
export const GUTTER_HOLD_EVENT = 'blok-gutter-hold';

export interface GutterHoldDetail {
  on: boolean;
  /** Where the pointer let go: the controls come back there without a pointer move. */
  rest?: { x: number; y: number };
}

const send = (detail: GutterHoldDetail): void => {
  // On document: the dragged part can leave the page before its drag ends.
  document.dispatchEvent(new CustomEvent<GutterHoldDetail>(GUTTER_HOLD_EVENT, { detail }));
};

/** Hide the controls until {@link releaseGutter}. */
export const holdGutter = (): void => send({ on: true });

/**
 * Let the controls show again.
 * @param rest - the resting pointer; left out, they wait for the next pointer move
 */
export const releaseGutter = (rest?: { x: number; y: number }): void => send({ on: false, ...(rest === undefined ? {} : { rest }) });
