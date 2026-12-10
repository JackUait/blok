/**
 * Blok in the header lockup looks at the pointer. Writes `--pg-gaze-x/y` on his
 * SVG in drawing units; the eyes' CSS moves them and eases the move.
 */
export type Point = [number, number];

/** How far the eyes travel, in units of his 20-unit drawing. Larger and they leave his body. */
export const GAZE_REACH: Point = [0.9, 0.7];

/** Pointer distance, in px, at which the eyes reach their limit. */
const GAZE_RANGE = 320;

export const gazeOffset = (centre: Point, pointer: Point): Point => {
  const dx = pointer[0] - centre[0];
  const dy = pointer[1] - centre[1];
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return [0, 0];
  }

  const reach = Math.min(1, length / GAZE_RANGE);

  return [dx / length * reach * GAZE_REACH[0], dy / length * reach * GAZE_REACH[1]];
};

export const mountHeaderGaze = (svg: SVGSVGElement | null): (() => void) => {
  if (svg === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return () => undefined;
  }

  const state: { pointer: Point | null; frame: number | null } = { pointer: null, frame: null };

  const paint = (): void => {
    state.frame = null;

    const box = svg.getBoundingClientRect();
    const [x, y] = state.pointer === null
      ? [0, 0]
      : gazeOffset([box.left + box.width / 2, box.top + box.height / 2], state.pointer);

    svg.style.setProperty('--pg-gaze-x', x.toFixed(3));
    svg.style.setProperty('--pg-gaze-y', y.toFixed(3));
  };

  const schedule = (): void => {
    if (state.frame === null) {
      state.frame = window.requestAnimationFrame(paint);
    }
  };

  const onMove = (event: PointerEvent): void => {
    state.pointer = [event.clientX, event.clientY];
    schedule();
  };

  const onLeave = (): void => {
    state.pointer = null;
    schedule();
  };

  document.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);

  return () => {
    document.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    if (state.frame !== null) {
      window.cancelAnimationFrame(state.frame);
    }
  };
};
