const DURATION = 240;
/** Never passes its target: the content lands once. */
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const flights = new WeakMap<Element, Animation>();

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Runs `change`, then glides each cell's blocks from where they were to where
 * the change put them. All blocks start together and take the same time, so a
 * cell's content moves as one piece.
 *
 * @param containers - the cells' block containers
 * @param change - moves the content, e.g. by setting the placement attribute
 */
export const moveCellContent = (containers: HTMLElement[], change: () => void): void => {
  const blocks = containers.flatMap(container => Array.from(container.children));

  if (prefersReducedMotion() || blocks.some(block => typeof block.animate !== 'function')) {
    change();

    return;
  }

  // Read before cancelling: a block in flight starts the next move from where it is now.
  const before = blocks.map(block => block.getBoundingClientRect());

  for (const block of blocks) {
    flights.get(block)?.cancel();
    flights.delete(block);
  }

  change();

  blocks.forEach((block, index) => {
    const after = block.getBoundingClientRect();
    const dx = before[index].left - after.left;
    const dy = before[index].top - after.top;

    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      return;
    }

    flights.set(block, block.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
      { duration: DURATION, easing: EASING },
    ));
  });
};
