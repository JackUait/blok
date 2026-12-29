import { useEffect, useRef, type RefObject } from 'react';
import { sceneProgress } from './scene-math';

export interface Frame {
  /** Smoothed progress through the scene, 0 to 1. */
  p: number;
  rect: DOMRect;
  still: boolean;
  now: number;
}

export type Scene = (el: HTMLElement, frame: Frame) => void;

interface Entry {
  el: HTMLElement;
  run: RefObject<Scene>;
  p: number | null;
}

/** Scenes this far outside the window are not drawn. */
const MARGIN = 200;
/** The share of the way to the scroll position a scene covers in one frame. */
const FOLLOW = 0.16;
const CLOSE = 0.0004;

const entries = new Set<Entry>();
let raf = 0;

const step = (now: number): void => {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // All reads come first: a scene's writes would force a layout for the next scene.
  const near = [...entries]
    .map((entry) => ({ entry, rect: entry.el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom >= -MARGIN && rect.top <= window.innerHeight + MARGIN);

  near.forEach(({ entry, rect }) => {
    const to = sceneProgress(rect.top, rect.height, window.innerHeight);

    entry.p = entry.p === null || still || Math.abs(to - entry.p) < CLOSE ? to : entry.p + (to - entry.p) * FOLLOW;
    entry.run.current(entry.el, { p: entry.p, rect, still, now });
  });
  raf = entries.size > 0 ? requestAnimationFrame(step) : 0;
};

/** Draws a scene on every frame while it is near the window. */
export const useScene = (ref: RefObject<HTMLElement | null>, scene: Scene): void => {
  const run = useRef(scene);

  run.current = scene;
  useEffect(() => {
    const el = ref.current;

    if (el === null) return undefined;

    const entry: Entry = { el, run, p: null };

    entries.add(entry);
    if (raf === 0) raf = requestAnimationFrame(step);

    return () => {
      entries.delete(entry);
      if (entries.size > 0) return;
      cancelAnimationFrame(raf);
      raf = 0;
    };
  }, [ref]);
};
