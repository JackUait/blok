import { MAX_HEIGHT_PX, MIN_HEIGHT_PX } from '../../image/resizer';
import type { EmbedServiceType } from '../../../shared/embed-registry';

export const DEFAULT_WIDTH = 580;
export const DEFAULT_HEIGHT = 320;

// Registry defaults run from netease (86 / 580, about 0.15) to TikTok
// (580 / 325, about 1.8); these bounds keep all of them.
const MIN_HEIGHT_PER_WIDTH = 0.1;
const MAX_HEIGHT_PER_WIDTH = 4;

const positive = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;

/** Keeps a ratio box's height within sane bounds of its width. */
export function clampRatioHeight(width: number, height: number): number {
  return Math.min(Math.max(height, width * MIN_HEIGHT_PER_WIDTH), width * MAX_HEIGHT_PER_WIDTH);
}

/**
 * The frame size a saved block may use. A fixed-height embed is a pixel
 * height in the bottom handle's range; any other embed is a ratio box.
 */
export function embedFrameSize(width: unknown, height: unknown, fixedHeight: boolean): { width: number; height: number } {
  const w = positive(width, DEFAULT_WIDTH);
  const h = positive(height, DEFAULT_HEIGHT);

  return {
    width: w,
    height: fixedHeight
      ? Math.min(Math.max(h, MIN_HEIGHT_PX), MAX_HEIGHT_PX)
      : clampRatioHeight(w, h),
  };
}

// Notion's block floors by kind, less the block's 16px padding.
const VIDEO_MIN_WIDTH_PX = 80;
const SOCIAL_MIN_WIDTH_PX = 234;
const DRIVE_MIN_WIDTH_PX = 284;
const EMBED_MIN_WIDTH_PX = 230;
const DRIVE_SERVICE = /^google(drive|docs|sheets|slides)/;

/** The smallest width a resize may give this embed, after Notion's kinds. */
export function embedMinWidthPx(service: string | undefined, type: EmbedServiceType | undefined): number {
  if (service !== undefined && DRIVE_SERVICE.test(service)) return DRIVE_MIN_WIDTH_PX;
  if (type === 'video' || type === 'audio' || type === 'map') return VIDEO_MIN_WIDTH_PX;
  if (type === 'social') return SOCIAL_MIN_WIDTH_PX;

  return EMBED_MIN_WIDTH_PX;
}

/** Notion's custom (generic) embed stops at 100px tall; Drive, and every other kind here, at 96. */
const GENERIC_MIN_HEIGHT_PX = 100;

/** The smallest height a bottom-handle drag may give this embed. */
export function embedMinHeightPx(service: string | undefined): number {
  return (service ?? '') === '' ? GENERIC_MIN_HEIGHT_PX : MIN_HEIGHT_PX;
}
