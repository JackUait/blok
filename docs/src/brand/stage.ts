import { CharacterRig } from './character/rig';
import type { CharacterWorld } from './character/rig';

/** One clock, one pointer and one frame loop for every logo on the page. */
const stage: { world: CharacterWorld; rigs: Set<CharacterRig>; frame: number | null; last: number | null } = {
  world: { now: 0, pointer: null, activeAt: 0 },
  rigs: new Set(),
  frame: null,
  last: null,
};

const onMove = (event: PointerEvent): void => {
  stage.world.pointer = [event.clientX, event.clientY];
  stage.world.activeAt = stage.world.now;
};

const onRelease = (): void => stage.rigs.forEach((rig) => rig.release(stage.world));

const onLeavePage = (): void => {
  stage.world.pointer = null;
};

const tick = (time: number): void => {
  // A tab that slept would hand over one huge step.
  const dt = stage.last === null ? 0 : Math.min(0.033, (time - stage.last) / 1000);

  stage.last = time;
  stage.world.now += dt;
  stage.rigs.forEach((rig) => rig.frame(dt, stage.world));
  stage.frame = requestAnimationFrame(tick);
};

const join = (rig: CharacterRig): void => {
  if (stage.rigs.has(rig)) return;
  stage.rigs.add(rig);
  if (stage.rigs.size > 1) return;
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onRelease);
  window.addEventListener('pointercancel', onRelease);
  document.documentElement.addEventListener('pointerleave', onLeavePage);
  stage.last = null;
  stage.frame = requestAnimationFrame(tick);
};

const leave = (rig: CharacterRig): void => {
  if (!stage.rigs.delete(rig) || stage.rigs.size > 0) return;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onRelease);
  window.removeEventListener('pointercancel', onRelease);
  document.documentElement.removeEventListener('pointerleave', onLeavePage);
  if (stage.frame !== null) cancelAnimationFrame(stage.frame);
  stage.frame = null;
};

const prefersStill = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Brings the logo's Blok to life. He moves only while he is on screen, and
 * stands still for people who asked for less motion.
 * @param host - the element that holds him; its content is replaced
 * @param lineUnits - his line, in units of his 20-unit box
 * @param target - he perks up while the pointer is over it and squashes while it is pressed
 * @returns a function that takes him off the stage
 */
export const mountLogoCharacter = (host: HTMLElement, lineUnits: number, target: HTMLElement): (() => void) => {
  // The rig draws a 1.25px line at the px size it is told, on a 20-unit box.
  // The logo scales with its font size, so the size is only a way to set his line.
  const rig = new CharacterRig(host, 25 / lineUnits);
  const off = new AbortController();
  const { signal } = off;
  const stroking: { last: number | null } = { last: null };
  // Without the observer nothing would ever stop his frames, so he stands still.
  const observer =
    prefersStill() || typeof IntersectionObserver !== 'function'
      ? null
      : new IntersectionObserver((entries) => entries.forEach((entry) => (entry.isIntersecting ? join(rig) : leave(rig))));

  rig.svg.removeAttribute('width');
  rig.svg.removeAttribute('height');
  observer?.observe(host);

  target.addEventListener(
    'pointerdown',
    () => {
      rig.press();
      rig.touch(stage.world);
    },
    { signal },
  );
  target.addEventListener('pointerenter', () => { rig.hover = true; }, { signal });
  target.addEventListener(
    'pointerleave',
    () => {
      rig.hover = false;
      stroking.last = null;
    },
    { signal },
  );
  host.addEventListener(
    'pointermove',
    (event) => {
      if (stroking.last !== null) rig.stroke(event.clientX - stroking.last, stage.world);
      stroking.last = event.clientX;
    },
    { passive: true, signal },
  );

  return () => {
    off.abort();
    observer?.disconnect();
    leave(rig);
  };
};
