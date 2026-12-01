import { IconPlayerVolume20, IconPlayerVolume16, IconPlayerVolumeMute20, IconPlayerVolumeMute16 } from '../icons';

interface WaveSpec {
  /** Chord x, half chord height and radius of the full wave in IconPlayerVolume20. */
  x: number;
  half: number;
  radius: number;
  /** Radius and half sweep (degrees) the wave starts from. */
  startRadius: number;
  startSweep: number;
}

export type VolumeIconSize = 16 | 20;

interface Drawing {
  on: string;
  mute: string;
  /** The y the waves are centred on. */
  centerY: number;
  waves: WaveSpec[];
}

// Full sizes mirror the two wave paths of IconPlayerVolume20 and IconPlayerVolume16. Change them together.
const DRAWINGS: Record<VolumeIconSize, Drawing> = {
  20: {
    on: IconPlayerVolume20,
    mute: IconPlayerVolumeMute20,
    centerY: 10,
    waves: [
      { x: 12.25, half: 2.25, radius: 3.25, startRadius: 2.5, startSweep: 32 },
      { x: 14.75, half: 4.5, radius: 6.5, startRadius: 5.5, startSweep: 22 },
    ],
  },
  16: {
    on: IconPlayerVolume16,
    mute: IconPlayerVolumeMute16,
    centerY: 8,
    waves: [
      { x: 10, half: 1.75, radius: 3, startRadius: 2.25, startSweep: 28 },
      { x: 12.25, half: 3.5, radius: 5.75, startRadius: 4.75, startSweep: 20 },
    ],
  },
};

/** A wave is fully opaque once it is this far into its own range. */
const FADE_IN = 1 / 6;

const round = (value: number): number => Math.round(value * 100) / 100;

const wavePath = (spec: WaveSpec, grown: number, centerY: number): string => {
  const centerX = spec.x - Math.sqrt(spec.radius ** 2 - spec.half ** 2);
  const fullSweep = Math.asin(spec.half / spec.radius);
  const startSweep = (spec.startSweep * Math.PI) / 180;
  const radius = spec.startRadius + (spec.radius - spec.startRadius) * grown;
  const sweep = startSweep + (fullSweep - startSweep) * grown;
  const x = round(centerX + radius * Math.cos(sweep));
  const dy = radius * Math.sin(sweep);
  const r = round(radius);
  const opacity = grown < FADE_IN ? ` opacity="${round(grown / FADE_IN)}"` : '';

  return `  <path d="M${x} ${round(centerY - dy)}A${r} ${r} 0 0 1 ${x} ${round(centerY + dy)}" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"${opacity}/>`;
};

/**
 * The speaker icon for a volume from 0 to 1. Each wave is a whole arc that grows
 * outward: the inner one over the first half of the range, the outer one over
 * the second. At 1 it is the IconPlayerVolume20 drawing. `muted` adds the cross,
 * so level 0 muted is the IconPlayerVolumeMute20 drawing. `size` 16 builds the
 * same from the 16 drawings.
 */
export const volumeLevelIcon = (level: number, muted = false, size: VolumeIconSize = 20): string => {
  const volume = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 1;
  const drawing = DRAWINGS[size];
  const [open, body] = drawing.on.trim().split('\n');
  const cross = muted ? [drawing.mute.trim().split('\n')[2]] : [];
  const waves = drawing.waves
    .map((spec, index) => ({ spec, grown: Math.min(1, volume * drawing.waves.length - index) }))
    .filter(({ grown }) => grown > 0)
    .map(({ spec, grown }) => wavePath(spec, grown, drawing.centerY));

  return ['', open, body, ...waves, ...cross, '</svg>', ''].join('\n');
};

export interface VolumeIcon {
  /** Draws the icon for this volume. `muted` shows the cross. */
  paint(level: number, muted: boolean): void;
  /** Switches between the 16 and the 20 drawing. */
  resize(size: VolumeIconSize): void;
  destroy(): void;
}

/** Share of the remaining distance covered per 60 Hz frame. */
const GLIDE = 0.25;
const FRAME_MS = 1000 / 60;
const SETTLED = 0.004;

const reducedMotion = (): boolean =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

/**
 * Keeps the speaker icon inside `host` in step with the volume. The waves glide
 * to a new level, so mute, unmute and a click on the slider track do not jump.
 */
export const createVolumeIcon = (host: HTMLElement, initialSize: VolumeIconSize = 20): VolumeIcon => {
  const state = { shown: 0, target: 0, muted: false, frame: 0, last: 0, painted: false, size: initialSize };

  const draw = (): void => {
    const svg = host.querySelector('svg');
    const markup = volumeLevelIcon(state.shown, state.muted, state.size);

    // Reuse the svg: the video player animates it, and a new node restarts that.
    // A drawing of another size has another canvas, so it needs a new node.
    if (svg === null || svg.getAttribute('viewBox') !== `0 0 ${state.size} ${state.size}`) {
      host.replaceChildren();
      host.insertAdjacentHTML('beforeend', markup);

      return;
    }
    svg.innerHTML = markup.slice(markup.indexOf('>') + 1, markup.lastIndexOf('</svg>'));
  };

  const step = (): void => {
    // Not the frame's own timestamp: it may count from another origin than `last`.
    const now = performance.now();
    const gap = state.target - state.shown;
    const share = 1 - (1 - GLIDE) ** (Math.max(0, now - state.last) / FRAME_MS);

    state.last = now;
    state.shown = Math.abs(gap) < SETTLED ? state.target : state.shown + gap * share;
    draw();
    state.frame = state.shown === state.target ? 0 : requestAnimationFrame(step);
  };

  return {
    paint(level, muted): void {
      state.target = muted ? 0 : Math.min(1, Math.max(0, level));
      state.muted = muted;
      if (!state.painted || reducedMotion()) {
        state.painted = true;
        state.shown = state.target;
      }
      draw();
      if (state.shown !== state.target && state.frame === 0) {
        state.last = performance.now();
        state.frame = requestAnimationFrame(step);
      }
    },
    resize(size): void {
      if (size === state.size) return;
      state.size = size;
      if (state.painted) draw();
    },
    destroy(): void {
      cancelAnimationFrame(state.frame);
      state.frame = 0;
    },
  };
};
