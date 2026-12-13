/**
 * Moves a value to `to` on a critically damped spring, starting at speed `v` (units/s).
 * Critical damping lands it once: it never flies past the target and hops back.
 * @returns a function that stops it
 */
export const spring = (
  from: number,
  to: number,
  v: number,
  set: (value: number) => void,
  done?: () => void,
  w = 22,
): (() => void) => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    set(to);
    done?.();
    return () => undefined;
  }
  let x = from;
  let speed = v;
  let t0 = performance.now();
  let id = 0;
  const step = (now: number): void => {
    const dt = Math.min(0.032, (now - t0) / 1000);
    t0 = now;
    speed += (-w * w * (x - to) - 2 * w * speed) * dt;
    x += speed * dt;
    // Semi-implicit steps can still edge past the target by a hair; the target is a wall.
    if ((from <= to && x >= to) || (from > to && x <= to) || (Math.abs(x - to) < 0.2 && Math.abs(speed) < 2)) {
      set(to);
      done?.();
      return;
    }
    set(x);
    id = requestAnimationFrame(step);
  };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
};
