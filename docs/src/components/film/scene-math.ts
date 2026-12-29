export const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value));

/** How far `p` is through the stretch from `from` to `to`. */
export const segment = (p: number, from: number, to: number): number => clamp((p - from) / (to - from));

export const ease = (t: number): number => t * t * (3 - 2 * t);

export const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

/** 0 when a pinned scene reaches the top of the window, 1 when its last screen is about to leave. */
export const sceneProgress = (top: number, height: number, viewport: number): number =>
  clamp(-top / Math.max(1, height - viewport)) + 0;

export const stepAt = (p: number, count: number): number => Math.min(count - 1, Math.floor(p * count));

/** How many words brighten at the same time. */
const WAVE = 5;

export const wordGlow = (q: number, index: number, count: number): number =>
  ease(clamp((q * (count + WAVE) - index) / WAVE));

export const comingGlow = (p: number, index: number, count: number): number => {
  const at = clamp(p * count - 0.5, 0, count - 1);

  return ease(clamp(1.15 - Math.abs(at - index) * 1.3));
};

/** An editor keeps a readable layout width; a narrower box shrinks it. */
export const coveredFit = (box: number, wanted: number): { width: number; scale: number } => {
  const width = Math.max(box, wanted);

  return { width, scale: width > 0 ? box / width : 1 };
};
