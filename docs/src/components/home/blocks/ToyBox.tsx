import { useEffect, useRef, useState } from 'react';
import type { ToyBoxScene } from './toybox/engine.js';
import { TOY_FILLS, TOY_PIECES } from './toybox/shapes';

/** How long the tile must hold a new size before the scene is rebuilt for it. */
const RESIZE_SETTLE_MS = 200;

/**
 * The 3D toy box of the hero: one chunky block per block type and Blok, in a physics pile.
 * The engine and its two libraries load only when the tile is near the viewport.
 * With no WebGL it stays a plain dark tile.
 */
export const ToyBox: React.FC = () => {
  const tile = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // A scene cannot change size, and a canvas that lost its context cannot get a new one: each build gets a fresh canvas.
  const [build, setBuild] = useState(0);

  useEffect(() => {
    const box = tile.current;
    const cv = canvas.current;

    if (!box || !cv) return;

    const state: { gone: boolean; scene: ToyBoxScene | null; size: string; timer: number } = { gone: false, scene: null, size: '', timer: 0 };
    const sizeOf = (): string => `${box.clientWidth}x${box.clientHeight}`;

    const start = async (): Promise<void> => {
      try {
        const { createToyBox } = await import('./toybox/engine.js');

        if (state.gone) return;

        const css = getComputedStyle(box);
        const hex = (name: string): string => (name === 'paper' ? '#f6f4ee' : css.getPropertyValue(`--toy-${name}`).trim());

        state.size = sizeOf();
        state.scene = createToyBox(box, cv, {
          look: 'slim',
          upright: true,
          eyes: false,
          pieces: TOY_PIECES.map(([label, width, height], i) => [label, width, height, hex(TOY_FILLS[i])]),
          font: css.getPropertyValue('--disp').trim(),
        });
      } catch {
        // The tile is decoration: with no engine or no scene it stays plain.
        state.scene = null;
      }
    };

    const near = new IntersectionObserver((entries) => {
      // Several notices can arrive in one call; only the last one is the current state.
      if (!entries[entries.length - 1].isIntersecting) return;
      near.disconnect();
      void start();
    }, { rootMargin: '300px' });

    near.observe(box);

    const resized = new ResizeObserver(() => {
      window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => {
        if (state.scene && sizeOf() !== state.size) setBuild((n) => n + 1);
      }, RESIZE_SETTLE_MS);
    });

    resized.observe(box);

    return () => {
      state.gone = true;
      window.clearTimeout(state.timer);
      near.disconnect();
      resized.disconnect();
      state.scene?.destroy();
    };
  }, [build]);

  return (
    <div className="tile t-blok t-box" id="toybox" ref={tile}>
      <canvas key={build} className="box3d" ref={canvas} aria-hidden="true" />
    </div>
  );
};
