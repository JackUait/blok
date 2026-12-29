/** Elements with an inline style that a gesture draws, and saves only at its end. */
const drawing = new WeakSet<Element>();

/**
 * A gesture writes the `style` of these elements on every move, and none of it
 * is in the saved data yet. Until the end is called, such a write still counts
 * as a change of the block for hosts, but the block is not saved for it: a big
 * table would be read whole on every move.
 * Call the end before the write that has to be saved.
 * @param elements - what the gesture draws
 * @returns the end of the gesture
 */
export const drawStyles = (elements: readonly Element[]): (() => void) => {
  elements.forEach((element) => drawing.add(element));

  return () => elements.forEach((element) => drawing.delete(element));
};

/** Whether a gesture that has not ended wrote this. */
export const isDrawnStyle = ({ type, attributeName, target }: MutationRecord): boolean =>
  type === 'attributes' && attributeName === 'style' && target instanceof Element && drawing.has(target);
