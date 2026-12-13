import { boxShownIn } from './box-shown';
import { WAVEFORM_BUCKETS } from './constants';
import { analyseMotion, encodeMotion } from './motion';
import { paintRidges } from './ridgeline';
import { findBeats, beatsCrossed, smoothLevel, kickAt, MAX_RIPPLES, RIPPLE_LIFE, type Ripple } from './ripples';

/**
 * Reduce raw mono samples to `buckets` peak values normalized to 0..1.
 * Each bucket holds the max absolute amplitude across its slice; the whole
 * array is then divided by the global max so the loudest bucket is 1.
 */

function bucketPeak(channel: Float32Array, start: number, end: number): number {
  return channel.slice(start, end).reduce((max, v) => Math.max(max, Math.abs(v)), 0);
}

export function computePeaks(channel: Float32Array, buckets = WAVEFORM_BUCKETS): number[] {
  if (channel.length === 0) return new Array<number>(buckets).fill(0);

  const step = channel.length / buckets;
  const out = Array.from({ length: buckets }, (_, b) => {
    const start = Math.floor(b * step);
    const end = Math.min(channel.length, Math.floor((b + 1) * step));
    return bucketPeak(channel, start, end);
  });

  const globalMax = Math.max(0, ...out);
  if (globalMax <= 0) return out;
  return out.map((v) => v / globalMax);
}

interface ChannelSource {
  numberOfChannels: number;
  length: number;
  getChannelData(ch: number): Float32Array;
}

/** Average all channels into one mono track. */
function monoOf(buffer: ChannelSource): Float32Array {
  const { numberOfChannels, length } = buffer;
  if (numberOfChannels <= 1) return buffer.getChannelData(0);

  const mono = new Float32Array(length);
  Array.from({ length: numberOfChannels }, (_, ch) => buffer.getChannelData(ch)).forEach((data) => {
    data.forEach((v, i) => { mono[i] += v / numberOfChannels; });
  });
  return mono;
}

/** Average all channels into one mono track, then reduce to peaks. */
export function peaksFromAudioBuffer(buffer: ChannelSource, buckets = WAVEFORM_BUCKETS): number[] {
  return computePeaks(monoOf(buffer), buckets);
}

/** The cover animation is a nice-to-have: a failure here must not cost the peaks. */
function motionOf(mono: Float32Array, sampleRate: number): string | undefined {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return undefined;
  try {
    return encodeMotion(analyseMotion(mono, sampleRate));
  } catch {
    return undefined;
  }
}

export function ratioFromPointer(clientX: number, rect: { left: number; width: number }): number {
  if (rect.width <= 0) return 0;
  const r = (clientX - rect.left) / rect.width;
  return Math.min(1, Math.max(0, r));
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  const w = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export interface DecodedAudio {
  peaks: number[];
  duration: number;
  /** Packed hits and loudness for the cover animation. See motion.ts. */
  motion?: string;
}

export async function decodePeaks(file: File): Promise<DecodedAudio | null> {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    const ctx = new Ctor();
    try {
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      const mono = monoOf(buffer);

      return { peaks: computePeaks(mono), duration: buffer.duration, motion: motionOf(mono, buffer.sampleRate) };
    } finally {
      void ctx.close();
    }
  } catch {
    return null;
  }
}

export interface WaveformHandle {
  destroy(): void;
}

export function attachWaveform(opts: {
  mount: HTMLElement;
  media: HTMLAudioElement;
  peaks: number[];
  /** Gets `--blok-audio-level` and `--blok-audio-kick` each frame; audio.css pulses the cover from the kick. */
  stage?: HTMLElement;
}): WaveformHandle {
  const { mount, media, peaks, stage } = opts;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('data-role', 'audio-waveform-canvas');
  canvas.className = 'blok-audio-waveform__canvas';
  mount.appendChild(canvas);

  const prefersReducedMotion = (): boolean =>
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  // Animation state. `playing` is true between play and pause/ended and pins the
  // boost energy at full. On pause we keep the loop alive briefly with `settling`
  // so the ridges glide back to rest (energy ramps 1→0) instead of snapping.
  const SETTLE_MS = 420;
  const anim = { playing: false, settling: false, settleStart: 0, rafId: 0, lastFrame: 0 };
  // From the ResizeObserver below. Starts true so a browser without it draws as before.
  const box = { shown: true, stageShown: true, held: false, level: 0, kick: 0 };

  const beats = findBeats(peaks);
  // `start` is a rAF timestamp; ages are measured against the frame being drawn.
  const fx: { ripples: Array<Omit<Ripple, 'age'> & { start: number }>; level: number; lastNow: number; lastPlayhead: number } = {
    ripples: [],
    level: 0,
    lastNow: 0,
    lastPlayhead: 0,
  };
  const SEEK_RIPPLE_STRENGTH = 0.6;

  const playheadNow = (): number => (media.duration ? media.currentTime / media.duration : 0) * peaks.length;

  const addRipple = (origin: number, strength: number, now: number): void => {
    fx.ripples.push({ origin, strength, start: now });
    if (fx.ripples.length > MAX_RIPPLES) fx.ripples.shift();
  };

  const ripplesAt = (now: number): Ripple[] =>
    fx.ripples.map((r) => ({ origin: r.origin, strength: r.strength, age: (now - r.start) / 1000 }));

  // A stage with no box shows nothing: keep the values and write them once it has one.
  const writeStage = (level: number, kick: number): void => {
    box.level = level;
    box.kick = kick;
    box.held = !box.stageShown;
    if (box.held) return;
    stage?.style.setProperty('--blok-audio-level', level.toFixed(3));
    stage?.style.setProperty('--blok-audio-kick', kick.toFixed(3));
  };

  // Advances ripples and the loudness level one frame and hands them to the cover.
  const stepFx = (now: number): void => {
    const playheadIndex = playheadNow();
    if (anim.playing) {
      beatsCrossed(beats, fx.lastPlayhead, playheadIndex).forEach((b) => addRipple(b.index, b.strength, now));
    }
    fx.lastPlayhead = playheadIndex;
    fx.ripples = fx.ripples.filter((r) => (now - r.start) / 1000 < RIPPLE_LIFE);

    const dt = fx.lastNow ? (now - fx.lastNow) / 1000 : 0;
    fx.lastNow = now;
    const under = peaks[Math.min(peaks.length - 1, Math.max(0, Math.floor(playheadIndex)))] ?? 0;
    fx.level = smoothLevel(fx.level, under * energyAt(now), dt);
    writeStage(fx.level, kickAt(ripplesAt(now)) * energyAt(now));
  };

  const energyAt = (now: number): number => {
    if (anim.playing) return 1;
    if (!anim.settling) return 0;
    return Math.min(1, Math.max(0, 1 - (now - anim.settleStart) / SETTLE_MS));
  };

  const draw = (now: number): void => {
    // A hidden canvas would force a style and layout flush here on every frame.
    if (!box.shown) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    // Resizing the backing store clears it; only pay that cost when the box
    // actually changed (every frame of the loop would otherwise reallocate).
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const energy = prefersReducedMotion() ? 0 : energyAt(now);
    const styles = getComputedStyle(canvas);

    paintRidges(ctx, {
      width: rect.width,
      height: rect.height,
      peaks,
      beats,
      playhead: playheadNow(),
      ink: styles.getPropertyValue('--blok-audio-bar-played').trim() || '#222',
      fill: styles.getPropertyValue('--blok-audio-ridge-fill').trim() || '#fff',
      energy,
      kick: energy > 0 ? kickAt(ripplesAt(now)) : 0,
      timeSeconds: now / 1000,
    });
  };

  const setSeekVar = (): void => {
    mount.style.setProperty(
      '--blok-audio-seek-pct',
      String(media.duration ? (media.currentTime / media.duration) * 100 : 0),
    );
  };

  const loop = (now: number): void => {
    anim.lastFrame = now;
    stepFx(now);
    draw(now);
    // Keep looping while playing, or while the post-pause settle still has energy.
    const keepGoing = anim.playing || (anim.settling && energyAt(now) > 0);
    if (keepGoing) {
      anim.rafId = requestAnimationFrame(loop);
    } else {
      anim.settling = false;
      anim.rafId = 0;
      fx.ripples = [];
      fx.level = 0;
      fx.lastNow = 0;
      writeStage(0, 0);
    }
  };

  const onPlay = (): void => {
    setSeekVar();
    anim.playing = true;
    anim.settling = false;
    fx.lastPlayhead = playheadNow();
    // No continuous loop under reduced motion — timeupdate alone advances the
    // landscape, with no swaying ridges.
    if (!anim.rafId && !prefersReducedMotion()) anim.rafId = requestAnimationFrame(loop);
  };
  const onStop = (): void => {
    // Hand off to the settle ramp so the ridges glide down rather than snap. Under
    // reduced motion there's no loop/boost to settle, so just stop.
    if (anim.playing && !prefersReducedMotion()) {
      anim.playing = false;
      anim.settling = true;
      anim.settleStart = globalThis.performance?.now?.() ?? 0;
      if (!anim.rafId) anim.rafId = requestAnimationFrame(loop);
    } else {
      anim.playing = false;
      anim.settling = false;
      if (anim.rafId) { cancelAnimationFrame(anim.rafId); anim.rafId = 0; }
      draw(0);
    }
  };

  // Keeps the landscape + seek var current while paused-seeking or when
  // the continuous loop is off (reduced motion). The loop owns drawing while it
  // runs, so skip the redundant paint then.
  const onTime = (): void => {
    setSeekVar();
    if (!anim.rafId) draw(0);
  };

  const seek = (clientX: number, splash = false): void => {
    if (!media.duration) return;
    media.currentTime = ratioFromPointer(clientX, canvas.getBoundingClientRect()) * media.duration;
    setSeekVar();
    // A landing splash, only while the loop runs to animate it.
    if (splash && anim.playing && anim.rafId) {
      fx.lastPlayhead = playheadNow();
      addRipple(fx.lastPlayhead, SEEK_RIPPLE_STRENGTH, globalThis.performance?.now?.() ?? 0);
    }
    if (!anim.rafId) draw(0);
  };
  const drag = { active: false };
  const onDown = (e: PointerEvent): void => { drag.active = true; seek(e.clientX, true); };
  const onMove = (e: PointerEvent): void => { if (drag.active) seek(e.clientX); };
  const onUp = (): void => { drag.active = false; };

  canvas.addEventListener('pointerdown', onDown);
  globalThis.addEventListener('pointermove', onMove);
  globalThis.addEventListener('pointerup', onUp);
  globalThis.addEventListener('pointercancel', onUp);
  media.addEventListener('play', onPlay);
  media.addEventListener('pause', onStop);
  media.addEventListener('ended', onStop);
  media.addEventListener('timeupdate', onTime);
  media.addEventListener('loadedmetadata', onTime);
  draw(0);

  // The canvas is still detached when this runs (the figure is appended to the
  // block afterwards), so the paint above is always a no-op — and while paused
  // no media event is guaranteed to follow. Watch the box instead: the ridges are
  // painted the moment the canvas has one, and repainted whenever it changes
  // (editor resize, or a container going from display:none to visible).
  const resizeObserver = typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((all) => {
      const stageWasShown = box.stageShown;

      box.stageShown = boxShownIn(all.filter((entry) => entry.target === stage), box.stageShown);
      if (!stageWasShown && box.stageShown && box.held) writeStage(box.level, box.kick);

      const entries = all.filter((entry) => entry.target === canvas);

      // A stage-only change is no reason to repaint the ridges.
      if (entries.length === 0 && all.length > 0) return;
      const wasShown = box.shown;

      box.shown = boxShownIn(entries, box.shown);
      // The running loop already repaints every frame; don't double-paint. But the
      // loop skipped this frame while hidden, so paint the frame it just stepped.
      if (!anim.rafId) draw(globalThis.performance?.now?.() ?? 0);
      else if (!wasShown && box.shown) draw(anim.lastFrame);
    });
  resizeObserver?.observe(canvas);
  if (stage) resizeObserver?.observe(stage);

  return {
    destroy(): void {
      resizeObserver?.disconnect();
      if (anim.rafId) cancelAnimationFrame(anim.rafId);
      anim.playing = false;
      canvas.removeEventListener('pointerdown', onDown);
      globalThis.removeEventListener('pointermove', onMove);
      globalThis.removeEventListener('pointerup', onUp);
      globalThis.removeEventListener('pointercancel', onUp);
      media.removeEventListener('play', onPlay);
      media.removeEventListener('pause', onStop);
      media.removeEventListener('ended', onStop);
      media.removeEventListener('timeupdate', onTime);
      media.removeEventListener('loadedmetadata', onTime);
      canvas.remove();
    },
  };
}
