import { CharacterRig } from './rig';
import type { CharacterState, CharacterWorld } from './rig';

export type { CharacterState } from './rig';

/** Blok, drawn in a host element and alive while he is on screen. */
export interface Character {
  setState(state: CharacterState): void;
  /** Someone typed: he stays awake. */
  touch(): void;
  /** Pleased for a moment. */
  cheer(): void;
  /** Looks down for a moment. */
  sadden(): void;
  /** Where he looks while listening, in viewport px. */
  lookAt(gaze: (() => readonly [number, number] | null) | null): void;
  /** He perks up while the pointer is over `target` and squashes while it is pressed. */
  pressOn(target: HTMLElement): void;
  destroy(): void;
}

/** One clock, one pointer and one frame loop for every Blok on the page. */
const stage: { world: CharacterWorld; rigs: Set<CharacterRig>; frame: number | null; last: number | null } = {
  world: { now: 0, pointer: null, activeAt: 0 },
  rigs: new Set(),
  frame: null,
  last: null,
};

const onMove = (event: Event): void => {
  if (event instanceof MouseEvent) {
    stage.world.pointer = [event.clientX, event.clientY];
  }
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
  if (stage.rigs.has(rig)) {
    return;
  }
  stage.rigs.add(rig);
  if (stage.rigs.size > 1) {
    return;
  }
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onRelease);
  window.addEventListener('pointercancel', onRelease);
  document.documentElement.addEventListener('pointerleave', onLeavePage);
  stage.last = null;
  stage.frame = requestAnimationFrame(tick);
};

const leave = (rig: CharacterRig): void => {
  if (!stage.rigs.delete(rig) || stage.rigs.size > 0) {
    return;
  }
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onRelease);
  window.removeEventListener('pointercancel', onRelease);
  document.documentElement.removeEventListener('pointerleave', onLeavePage);
  if (stage.frame !== null) {
    cancelAnimationFrame(stage.frame);
  }
  stage.frame = null;
};

const prefersStill = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Draws Blok into `host`. He moves only while he is on screen, and stands
 * still for people who asked for less motion.
 * @param host - the element that holds him; its content is replaced
 * @param size - the px he is shown at
 */
export const mountCharacter = (host: HTMLElement, size: 20 | 24 | 28): Character => {
  const rig = new CharacterRig(host, size);
  const spots: Array<[HTMLElement, string, EventListener]> = [];
  // Without the observer nothing would ever stop his frames, so he stands still.
  const observer = prefersStill() || typeof IntersectionObserver !== 'function'
    ? null
    : new IntersectionObserver((entries) => entries.forEach((entry) => (entry.isIntersecting ? join(rig) : leave(rig))));

  observer?.observe(host);

  const stroking = { last: null as number | null };
  const onStroke = (event: Event): void => {
    if (!(event instanceof MouseEvent)) {
      return;
    }
    if (stroking.last !== null) {
      rig.stroke(event.clientX - stroking.last, stage.world);
    }
    stroking.last = event.clientX;
  };
  const onStrokeEnd = (): void => {
    stroking.last = null;
  };

  host.addEventListener('pointermove', onStroke, { passive: true });
  host.addEventListener('pointerleave', onStrokeEnd);

  /** Off screen or still, a change shows at once as a pose. */
  const pose = (): void => {
    if (!stage.rigs.has(rig)) {
      rig.settle(stage.world);
    }
  };

  return {
    setState: (state): void => {
      rig.setState(state, stage.world);
      pose();
    },
    touch: (): void => rig.touch(stage.world),
    cheer: (): void => rig.cheer(stage.world),
    sadden: (): void => rig.sadden(stage.world),
    lookAt: (gaze): void => {
      rig.gaze = gaze;
    },
    pressOn: (target): void => {
      const listen = (type: string, listener: EventListener): void => {
        target.addEventListener(type, listener);
        spots.push([target, type, listener]);
      };

      listen('pointerdown', () => {
        rig.press();
        rig.touch(stage.world);
      });
      listen('pointerenter', () => {
        rig.hover = true;
      });
      listen('pointerleave', () => {
        rig.hover = false;
      });
    },
    destroy: (): void => {
      observer?.disconnect();
      leave(rig);
      host.removeEventListener('pointermove', onStroke);
      host.removeEventListener('pointerleave', onStrokeEnd);
      spots.splice(0).forEach(([target, type, listener]) => target.removeEventListener(type, listener));
    },
  };
};
