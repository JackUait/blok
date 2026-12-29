import { setAttributeIfChanged } from '../../../utils/write-if-changed';
import { buildCharacter, DOODLE_PEN, EYE_HEIGHT, EYE_WIDTH, EYE_Y, LINE, LOOPS, TANGLE, WORD_PEN, ZZZ } from './drawing';

export type CharacterState = 'rest' | 'listen' | 'think' | 'write' | 'done' | 'stop';

/** What the rig reads from outside each frame. Times are in seconds on one shared clock. */
export interface CharacterWorld {
  now: number;
  /** The pointer in viewport px, or null when it left the page. */
  pointer: readonly [number, number] | null;
  /** When someone last moved the pointer. */
  activeAt: number;
}

/** Seconds left alone at rest before his eyes droop, and before he sleeps. */
export const SLEEPY_AFTER = 40;
export const ASLEEP_AFTER = 60;

type Mood = 'awake' | 'sleepy' | 'asleep';
type Mark = '' | 'line' | 'tangle' | 'zzz';
type Point = readonly [number, number];

interface Spring {
  x: number;
  v: number;
  t: number;
  k: number;
}

const MARK_PATH: Record<Exclude<Mark, ''>, string> = { line: LINE, tangle: TANGLE, zzz: ZZZ };

/** How far the pointer is, in px, when his eyes are turned all the way. */
const GAZE_RANGE = 90;

/** Px of stroking that pleases him, and how many px wear off each second: a pointer that only crosses him never gets there. */
const STROKE_PLEASES = 36;
const STROKE_FADES = 45;

/** Longest spring step, in seconds. Past ~20ms the stiffest spring (k 1600) swings wider each step. */
const SPRING_STEP = 1 / 120;

const spring = (k: number, x = 0): Spring => ({ x, v: 0, t: x, k });

/** Critically damped: lands once and never passes its target. */
const step = (s: Spring, dt: number): void => {
  const a = -s.k * (s.x - s.t) - 2 * Math.sqrt(s.k) * s.v;

  Object.assign(s, { v: s.v + a * dt });
  Object.assign(s, { x: s.x + s.v * dt });
};

/** The pen: slow, fast, slow. */
const ease = (q: number): number => (q < 0.5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2);

/** A part he shows, and its copy in the mask that cuts it out of a filled body. */
const part = <T extends SVGElement>(svg: SVGSVGElement, name: string): T[] => [...svg.querySelectorAll<T>(`[data-blok-character-part="${name}"], [data-blok-character-cut="${name}"]`)];

/** The pose one frame asks for, before the springs move toward it. */
interface Pose {
  want: Point;
  /** How far along the row he reads while writing, 0..1. */
  row: number;
}

/**
 * Moves Blok. One rig per drawing; a stage calls frame() on every animation frame.
 * All motion is springs and a pen offset, so nothing overshoots.
 */
export class CharacterRig {
  public readonly svg: SVGSVGElement;

  /** The pointer is over him or the row that holds him. */
  public hover = false;

  /** Where he looks while listening, in viewport px. */
  public gaze: (() => Point | null) | null = null;

  private readonly all: SVGElement;
  private readonly faces: SVGElement[];
  private readonly doodle: SVGElement;
  private readonly eyes: SVGElement[];
  private readonly joy: SVGElement[];
  private readonly flat: SVGElement[];
  private readonly line: number;
  private readonly s = {
    gx: spring(900),
    gy: spring(900),
    open: spring(1600, 1),
    fx: spring(140),
    fy: spring(140),
    lean: spring(90),
    sx: spring(320, 1),
    sy: spring(320, 1),
    by: spring(500),
    cl: spring(140),
    ch: spring(260, 1),
    cw: spring(260, 1),
    cy: spring(260),
  };

  private state: CharacterState = 'rest';
  private born = 0;
  private activeAt = 0;
  private pressed = false;
  /** Px of side-to-side pointer travel over him that has not worn off yet. */
  private stroked = 0;
  private joyUntil = 0;
  private sadUntil = 0;
  private pulseUntil = 0;
  private wasAsleep = false;
  private held: Point = [0, 0];
  private heldAt = 0;
  /** Set on his first moving frame: the shared clock may be far along by then. */
  private nextBlink: number | null = null;
  private blinkUntil = 0;
  private wander: Point = [0, 0];
  private nextWander = 0;
  private think: Point = [0.7, -0.9];
  private nextThink = 0;
  private nextTurn = 0;
  private rock = 0;
  /** The mark drawn now, the one wanted, and the pen's move between them. */
  private mark: Mark = '';
  private markTo: Mark = '';
  private penMove: 'erase' | 'write' | '' = '';
  private penAt = 0;
  private eraseFrom = 0;
  private lastOffset = 0;
  private facing = 'dot';

  /**
   * @param host - the element his drawing goes into
   * @param size - the px he is shown at
   * @param random - 0..1, for blinks and glances
   */
  public constructor(host: HTMLElement, size: number, private readonly random: () => number = Math.random) {
    this.svg = buildCharacter(size);
    this.line = 1.25 * 20 / size;
    [this.all] = part(this.svg, 'all');
    this.faces = part(this.svg, 'face');
    [this.doodle] = part(this.svg, 'doodle');
    this.eyes = part(this.svg, 'eye');
    this.joy = part(this.svg, 'joy');
    this.flat = part(this.svg, 'flat');
    host.replaceChildren(this.svg);
    this.settle({ now: 0, pointer: null, activeAt: 0 });
  }

  public setState(state: CharacterState, world: CharacterWorld): void {
    if (state === this.state) {
      return;
    }
    this.state = state;
    this.born = world.now;
    this.activeAt = world.now;
    this.svg.setAttribute('data-blok-character', state);
  }

  /** Someone typed or pressed near him: he stays awake. */
  public touch(world: CharacterWorld): void {
    this.activeAt = world.now;
  }

  public press(): void {
    this.pressed = true;
  }

  public release(world: CharacterWorld): void {
    if (this.pressed) {
      this.pressed = false;
      this.joyUntil = world.now + 0.9;
    }
  }

  /**
   * The pointer moved `distance` px across him. Enough of it in a short while pleases him.
   * @param distance - px moved since the last call
   * @param world - the clock and the pointer
   */
  public stroke(distance: number, world: CharacterWorld): void {
    this.stroked += Math.abs(distance);
    if (this.stroked > STROKE_PLEASES) {
      this.joyUntil = Math.max(this.joyUntil, world.now + 0.45);
      this.activeAt = world.now;
    }
  }

  /** Pleased for a moment, as after Keep. */
  public cheer(world: CharacterWorld): void {
    this.joyUntil = world.now + 1.1;
  }

  /** Looks down for a moment, as after Discard. */
  public sadden(world: CharacterWorld): void {
    this.sadUntil = world.now + 1.1;
  }

  /** A still pose for the state, with its mark fully drawn. For reduced motion. */
  public settle(world: CharacterWorld): void {
    this.frame(0, world, true);
  }

  /**
   * Advance by `dt` seconds and draw.
   * @param dt - seconds since the last frame
   * @param world - the clock and the pointer
   * @param still - jump to the pose instead of moving toward it
   */
  public frame(dt: number, world: CharacterWorld, still = false): void {
    const now = world.now;

    this.stroked = Math.max(0, this.stroked - STROKE_FADES * dt);

    const mood = this.mood(world);
    const box = this.svg.getBoundingClientRect();
    const centre: Point = [box.left + box.width / 2, box.top + box.height / 2];
    const near = this.hover || (world.pointer !== null && Math.hypot(world.pointer[0] - centre[0], world.pointer[1] - centre[1]) < Math.max(box.width * 0.75, 26));
    const curious = near && this.state === 'rest' && mood === 'awake';
    const glad = this.state === 'done' || now < this.joyUntil;

    if (this.wasAsleep && mood !== 'asleep' && this.state === 'rest') {
      // Waking: eyes pop open, and no blink right after.
      this.pulseUntil = now + 0.45;
      this.nextBlink = now + 0.55;
    }
    this.wasAsleep = mood === 'asleep';

    const pose = this.look(world, mood, centre, still);

    this.lids(now, mood, curious, still);
    this.body(now, mood, curious, still);
    this.loops(now, mood, curious, glad, still);

    if (still) {
      Object.values(this.s).forEach((s) => Object.assign(s, { x: s.t, v: 0 }));
    } else {
      const steps = Math.ceil(dt / SPRING_STEP);

      Object.values(this.s).forEach((s) => Array.from({ length: steps }).forEach(() => step(s, dt / steps)));
    }

    this.draw(now, mood, glad, still);
    this.pen(dt, now, mood, pose.row, still);
  }

  private mood(world: CharacterWorld): Mood {
    if (this.state !== 'rest') {
      return 'awake';
    }

    const idle = world.now - Math.max(world.activeAt, this.activeAt);

    if (idle > ASLEEP_AFTER) {
      return 'asleep';
    }

    return idle > SLEEPY_AFTER ? 'sleepy' : 'awake';
  }

  /** Where his eyes go. Eyes dart from point to point, except along a row he reads. */
  private look(world: CharacterWorld, mood: Mood, centre: Point, still: boolean): Pose {
    const now = world.now;
    const toward = (target: Point): Point => {
      const dx = target[0] - centre[0];
      const dy = target[1] - centre[1];
      const length = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, length / GAZE_RANGE);

      return [dx / length * reach, dy / length * reach];
    };
    const pose = this.wanted(world, mood, toward, still);
    const { gx, gy } = this.s;

    if (this.state === 'write' || still) {
      this.held = pose.want;
      gx.k = 400;
      gy.k = 400;
    } else {
      const jump = Math.hypot(pose.want[0] - this.held[0], pose.want[1] - this.held[1]);

      const moves = jump > 0.28 || (jump > 0.04 && now - this.heldAt > 0.45);

      if (moves && jump > 1) {
        // A long jump comes with a blink, as real eyes do.
        this.blinkUntil = now + 0.08;
      }
      if (moves) {
        this.held = pose.want;
        this.heldAt = now;
      }
      gx.k = 900;
      gy.k = 900;
    }
    [gx.t, gy.t] = this.held;

    return pose;
  }

  private wanted(world: CharacterWorld, mood: Mood, toward: (target: Point) => Point, still: boolean): Pose {
    const now = world.now;

    switch (this.state) {
      case 'rest': {
        if (mood === 'asleep') {
          return { want: [0, 0.4], row: 0 };
        }
        if (world.pointer !== null && now - world.activeAt < 2.5) {
          return { want: toward(world.pointer), row: 0 };
        }
        if (!still && now > this.nextWander) {
          this.wander = this.random() < 0.35 ? [0, 0] : [(this.random() * 2 - 1) * 0.9, (this.random() * 2 - 1) * 0.6];
          this.nextWander = now + 0.9 + this.random() * 2.2;
        }

        return { want: still ? [0, 0] : this.wander, row: 0 };
      }
      case 'listen': {
        const target = this.gaze?.() ?? null;

        return { want: target === null ? [0, 0] : toward(target), row: 0 };
      }
      case 'think': {
        if (!still && now > this.nextThink) {
          this.think = [(this.think[0] > 0 ? -1 : 1) * (0.4 + this.random() * 0.5), -0.6 - this.random() * 0.4];
          this.nextThink = now + 0.7 + this.random() * 0.9;
        }

        return { want: still ? [0, -0.8] : this.think, row: 0 };
      }
      case 'write': {
        if (still) {
          return { want: [0, 0.4], row: 1 };
        }

        // Two rows every 2.8s. The last 18% of a row is his eyes going back.
        const pair = ((now - this.born) % 2.8) / 2.8;
        const row = Math.min(1, ((pair * 2) % 1) / 0.82);

        return { want: [-0.9 + 1.8 * row, pair < 0.5 ? 0.1 : 0.75], row };
      }
      case 'done':
      case 'stop':
        return { want: [0, 0], row: 0 };
    }
  }

  private lids(now: number, mood: Mood, curious: boolean, still: boolean): void {
    if (!still && this.nextBlink === null) {
      this.nextBlink = now + 1 + this.random() * 3;
    }
    if (!still && this.nextBlink !== null && now > this.nextBlink && mood !== 'asleep') {
      this.blinkUntil = now + 0.09;
      this.nextBlink = now + (this.random() < 0.2 ? 0.26 : 1.8 + this.random() * 4.2);
    }

    const open = [
      this.state === 'think' ? 0.82 : null,
      this.state === 'listen' ? 1.22 : null,
      mood === 'sleepy' ? 0.42 : null,
      curious ? 1.16 : null,
      now < this.pulseUntil ? 1.25 : null,
      mood === 'asleep' || now < this.blinkUntil || this.pressed ? 0 : null,
    ].reduce<number>((value, next) => next ?? value, 1);

    this.s.open.t = open;
  }

  private body(now: number, mood: Mood, curious: boolean, still: boolean): void {
    const s = this.s;
    const age = now - this.born;

    s.fx.t = s.gx.t * 0.55;
    s.fy.t = s.gy.t * 0.4;
    if (this.state !== 'think') {
      this.rock = 0;
    }
    s.lean.t = (this.state === 'stop' ? 7 : s.gx.t * 3) + this.rock;
    if (this.state === 'listen') {
      // A curious tilt, to one side and now and then the other.
      s.lean.t = Math.floor(age / 2.8) % 2 === 1 ? -7 : 7;
    }

    const size = ((): Point => {
      if (this.pressed) {
        return [1.1, 0.84];
      }
      if (this.state === 'listen') {
        return [0.975, 1.055];
      }

      return curious ? [0.985, 1.035] : [1, 1];
    })();

    [s.sx.t, s.sy.t] = size;
    s.by.t = ((): number => {
      if (mood === 'asleep') {
        return 0.3;
      }

      return this.state === 'done' && age < 0.2 ? 0.9 : 0;
    })();

    if (!still && this.state === 'think' && now > this.nextTurn) {
      this.rock = this.rock > 0 ? -5 : 5;
      this.nextTurn = now + 2.2;
    }
  }

  /** His doodle shows his mood. It moves from his state, never on its own clock. */
  private loops(now: number, mood: Mood, curious: boolean, glad: boolean, still: boolean): void {
    const s = this.s;
    const age = now - this.born;
    // Later lines win, as moods stack: pressed beats pleased beats curious.
    const shape = [
      curious ? { ch: 1.3, cy: -0.2 } : {},
      this.state === 'listen' ? { ch: 1.4, cy: -0.25 } : {},
      this.state === 'think' ? { ch: 1.1, cw: still ? 1 : 1 + 0.13 * Math.sin(age * 4.2) } : {},
      glad ? { ch: this.state === 'done' && age > 0.7 ? 1.15 : 1.45 } : {},
      this.state === 'stop' || now < this.sadUntil ? { ch: 0.35, cy: 0.5 } : {},
      mood === 'sleepy' ? { ch: 0.65, cy: 0.3 } : {},
      mood === 'asleep' ? { ch: 0.3, cy: 0.9 } : {},
      now < this.pulseUntil ? { ch: 1.4 } : {},
      this.pressed ? { ch: 0.5 } : {},
      // A mark keeps its own shape.
      this.mark === '' ? {} : { ch: 1, cw: 1, cy: 0 },
    ].reduce<{ ch: number; cw: number; cy: number }>((value, next) => ({ ...value, ...next }), { ch: 1, cw: 1, cy: 0 });

    s.ch.t = shape.ch;
    s.cw.t = shape.cw;
    s.cy.t = shape.cy;
    s.cl.t = s.gx.t * 7;
  }

  private draw(now: number, mood: Mood, glad: boolean, still: boolean): void {
    const s = this.s;
    const breath = ((): number => {
      if (still) {
        return 0;
      }

      return mood === 'asleep' ? 0.03 * Math.sin(now * 1.25) : 0.012 * Math.sin(now * 1.75);
    })();
    const facing = ((): string => {
      if (glad) {
        return 'joy';
      }

      return this.state === 'stop' ? 'flat' : 'dot';
    })();
    const sad = now < this.sadUntil ? 0.9 : 0;
    // A shut eye stays a 0.5 line, however the body is squashed.
    const least = 0.5 / Math.min(1, s.sy.x);
    const height = Math.max(least, Math.min(EYE_HEIGHT * 1.27, EYE_HEIGHT * s.open.x));

    if (facing !== this.facing) {
      this.facing = facing;
      this.eyes.forEach((eye) => eye.setAttribute('display', facing === 'dot' ? 'inline' : 'none'));
      this.joy.forEach((eye) => eye.setAttribute('display', facing === 'joy' ? 'inline' : 'none'));
      this.flat.forEach((eye) => eye.setAttribute('display', facing === 'flat' ? 'inline' : 'none'));
    }
    // A thousandth of the scale moves an edge under a hundredth of a px, which nobody sees.
    setAttributeIfChanged(this.all, 'transform', `translate(${(s.fx.x * 0.5).toFixed(3)} ${s.by.x.toFixed(3)}) rotate(${s.lean.x.toFixed(2)} 10 16.4) translate(10 16.4) scale(${s.sx.x.toFixed(3)} ${(s.sy.x + breath).toFixed(3)}) translate(-10 -16.4)`);
    this.faces.forEach((face) => setAttributeIfChanged(face, 'transform', `translate(${(s.fx.x + s.gx.x * 0.9).toFixed(3)} ${(s.fy.x + s.gy.x * 0.7 + sad).toFixed(3)})`));
    this.eyes.forEach((eye) => {
      setAttributeIfChanged(eye, 'y', (EYE_Y - height / 2).toFixed(3));
      setAttributeIfChanged(eye, 'height', height.toFixed(3));
      setAttributeIfChanged(eye, 'rx', Math.min(EYE_WIDTH / 2, height / 2).toFixed(3));
    });
    setAttributeIfChanged(this.doodle, 'transform', `translate(${(s.gx.x * 0.6).toFixed(3)} ${s.cy.x.toFixed(3)}) rotate(${s.cl.x.toFixed(2)} 10 12) translate(10 3.7) scale(${s.cw.x.toFixed(3)} ${s.ch.x.toFixed(3)}) translate(-10 -3.7)`);
  }

  private wantedMark(mood: Mood): Mark {
    if (mood === 'asleep') {
      return 'zzz';
    }
    if (this.state === 'think') {
      return 'tangle';
    }

    return this.state === 'listen' ? 'line' : '';
  }

  private setMark(mark: Mark): void {
    this.mark = mark;
    this.doodle.setAttribute('d', mark === '' ? LOOPS : MARK_PATH[mark]);
    this.doodle.setAttribute('stroke-width', String(Number((this.line * (mark === 'zzz' ? WORD_PEN : DOODLE_PEN)).toFixed(4))));
  }

  /**
   * The pen on the doodle line. Offset 1 is not started, 0 fully drawn, and
   * below 0 the start of the line runs after its end until it is gone at -1.
   */
  private pen(dt: number, now: number, mood: Mood, row: number, still: boolean): void {
    const to = this.wantedMark(mood);

    if (still) {
      this.markTo = to;
      this.penMove = '';
      this.lastOffset = 0;
      if (this.mark !== to) {
        this.setMark(to);
      }
      this.setOffset(null);

      return;
    }
    if (to !== this.markTo) {
      this.markTo = to;
      if (this.penMove !== 'erase') {
        this.penMove = 'erase';
        this.penAt = now;
        // A half-drawn line is taken back from where the pen is, not from the full line.
        this.eraseFrom = this.mark !== 'zzz' && Math.abs(this.lastOffset) > 0.02 ? this.lastOffset : 0;
      }
    }

    const offset = this.offsetNow(dt, now, row);

    this.lastOffset = offset ?? 0;
    this.setOffset(offset);
  }

  private offsetNow(dt: number, now: number, row: number): number | null {
    const age = now - this.penAt;

    if (this.penMove === 'erase') {
      const q = Math.min(1, age / (this.mark === '' ? 0.3 : 0.5));

      if (q >= 1) {
        this.setMark(this.markTo);
        // The line and the tangle write themselves; a word and his loops are written once.
        this.penMove = this.mark === 'line' || this.mark === 'tangle' ? '' : 'write';
        this.penAt = now;

        return 1;
      }

      return this.eraseFrom > 0 ? this.eraseFrom + (1 - this.eraseFrom) * ease(q) : this.eraseFrom + (-1 - this.eraseFrom) * ease(q);
    }
    if (this.penMove === 'write') {
      // Half a second, plus a quarter second per letter of a word.
      const q = Math.min(1, age / (this.mark === 'zzz' ? 1.23 : 0.5));

      if (q >= 1) {
        this.penMove = '';
      }

      return 1 - ease(q);
    }
    if (this.mark === '' && this.state === 'write') {
      return (1 - row) * 0.85;
    }
    if (this.mark === '' && Math.abs(this.lastOffset) > 0.02) {
      return this.heal(dt);
    }
    if (this.mark === 'line' || this.mark === 'tangle') {
      // Written in 1.5s, rests, runs off from 2.3s to 2.9s, starts again at 3.3s.
      const lap = age % 3.3;

      if (lap < 2.3) {
        return 1 - ease(Math.min(1, lap / 1.5));
      }

      return lap < 2.9 ? -ease((lap - 2.3) / 0.6) : -1;
    }

    return null;
  }

  /** His loops fill back in from wherever a row left them. */
  private heal(dt: number): number {
    const next = this.lastOffset - dt * 2.5;

    if (next < -1) {
      return 1;
    }

    return this.lastOffset > 0 && next < 0 ? 0 : next;
  }

  private setOffset(offset: number | null): void {
    setAttributeIfChanged(this.doodle, 'stroke-dasharray', offset === null ? 'none' : '1 1');
    // Round caps leave a dot where a fully hidden dash ends.
    setAttributeIfChanged(this.doodle, 'visibility', offset !== null && Math.abs(offset) > 0.995 ? 'hidden' : 'visible');
    setAttributeIfChanged(this.doodle, 'stroke-dashoffset', offset === null ? '0' : offset.toFixed(3));
  }
}
