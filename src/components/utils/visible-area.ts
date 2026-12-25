/** Less covered than this is the browser's own bar, not a keyboard. */
const KEYBOARD_MIN = 60;

export interface VisibleArea {
  width: number;
  /** Window coordinates, like getBoundingClientRect. */
  top: number;
  bottom: number;
  height: number;
  /** How much of the window's bottom the keyboard covers. */
  covered: number;
}

/**
 * The part of the window that a person sees. A keyboard laid over the page changes only the visual
 * viewport, not the window. With no keyboard this is the window itself.
 */
export const visibleArea = (): VisibleArea => {
  const { innerWidth: width, innerHeight, visualViewport: view } = window;
  const whole = { width, top: 0, bottom: innerHeight, height: innerHeight, covered: 0 };

  // A pinch zoom makes the visual viewport smaller too, with no keyboard.
  if (view === null || view === undefined || view.scale > 1.01 || innerHeight - view.height < KEYBOARD_MIN) {
    return whole;
  }
  const bottom = Math.min(innerHeight, view.offsetTop + view.height);

  return { width, top: view.offsetTop, bottom, height: view.height, covered: innerHeight - bottom };
};

/** Calls back on each change of the visible area. Returns the way to stop. */
export const watchVisibleArea = (onChange: () => void): (() => void) => {
  const view = window.visualViewport;

  view?.addEventListener('resize', onChange);
  view?.addEventListener('scroll', onChange);

  return () => {
    view?.removeEventListener('resize', onChange);
    view?.removeEventListener('scroll', onChange);
  };
};
