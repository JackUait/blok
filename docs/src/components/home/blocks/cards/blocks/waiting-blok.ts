import { CharacterRig } from '../../../../../brand/character/rig';
import type { CharacterWorld } from '../../../../../brand/character/rig';
import { LOGO } from '../../../../../brand/logo-geometry';

export interface WaitingBlok {
  /** The block arrived: he is pleased for a moment. */
  cheer: () => void;
  /** The block could not be loaded: he stops thinking and looks down. */
  fail: () => void;
  /** Takes him off the page and stops his frames. */
  stop: () => void;
}

const prefersStill = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Blok himself, thinking, while a block loads. He has his own clock, because
 * he lives only for the wait.
 * @param host - the element his drawing goes into
 */
export const mountWaitingBlok = (host: HTMLElement): WaitingBlok => {
  // Same line as the logo's Blok, so the two read as one character.
  const rig = new CharacterRig(host, 25 / LOGO.lineUnits);
  const world: CharacterWorld = { now: 0, pointer: null, activeAt: 0 };
  const loop: { frame: number | null; last: number | null } = { frame: null, last: null };
  const still = prefersStill();

  const onMove = (event: PointerEvent): void => {
    world.pointer = [event.clientX, event.clientY];
    world.activeAt = world.now;
  };

  const tick = (time: number): void => {
    // A tab that slept would hand over one huge step.
    const dt = loop.last === null ? 0 : Math.min(0.033, (time - loop.last) / 1000);

    loop.last = time;
    world.now += dt;
    rig.frame(dt, world);
    loop.frame = requestAnimationFrame(tick);
  };

  rig.svg.removeAttribute('width');
  rig.svg.removeAttribute('height');
  rig.setState('think', world);

  if (still) {
    rig.settle(world);
  } else {
    window.addEventListener('pointermove', onMove, { passive: true });
    loop.frame = requestAnimationFrame(tick);
  }

  return {
    cheer: () => rig.cheer(world),
    fail: () => {
      rig.setState('rest', world);
      rig.sadden(world);
      if (still) rig.settle(world);
    },
    stop: () => {
      window.removeEventListener('pointermove', onMove);
      if (loop.frame !== null) cancelAnimationFrame(loop.frame);
      loop.frame = null;
    },
  };
};
