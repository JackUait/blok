import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../hooks/useTheme';
import { cn } from '@/lib/utils';
import type { DemoName } from './demos';
import type { LiveEditor } from './live';
import { coveredFit } from './scene-math';

interface LiveBlokProps {
  demo: DemoName;
  /** The narrowest layout the editor gets on a wide screen and on a phone. A narrower box shrinks it. */
  width?: number;
  phoneWidth?: number;
  /** The box takes the height of what is in it. */
  auto?: boolean;
  /** A picture: nothing in it can be pressed. */
  still?: boolean;
  className?: string;
  onReady?: () => void;
}

/** Early enough that an editor is up before its box is seen. */
const NEAR = '1600px 0px';
const PHONE = 640;

/** A real Blok in a box. It starts shortly before the box scrolls into view. */
export const LiveBlok: React.FC<LiveBlokProps> = ({ demo, width = 0, phoneWidth = 340, auto = false, still = true, className, onReady }) => {
  const { resolvedTheme } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const fit = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const editor = useRef<LiveEditor | null>(null);
  const [ready, setReady] = useState(false);
  const theme = useRef(resolvedTheme);
  const readyRef = useRef(onReady);

  theme.current = resolvedTheme;
  readyRef.current = onReady;

  useEffect(() => {
    editor.current?.theme.set(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    const [outer, inner] = [box.current, fit.current];

    if (outer === null || inner === null) return undefined;

    const size = (): void => {
      const css = getComputedStyle(outer);
      const pad = (a: string, b: string): number => (parseFloat(a) || 0) + (parseFloat(b) || 0);
      const room = outer.clientWidth - pad(css.paddingLeft, css.paddingRight);
      const { width: laid, scale } = coveredFit(room, window.innerWidth < PHONE ? phoneWidth : width);

      inner.style.width = `${laid}px`;
      inner.style.transform = scale < 1 ? `scale(${scale})` : '';
      if (auto) outer.style.height = `${inner.offsetHeight * scale + pad(css.paddingTop, css.paddingBottom)}px`;
    };
    const watch = new ResizeObserver(size);

    size();
    watch.observe(outer);
    watch.observe(inner);

    return () => watch.disconnect();
  }, [auto, width, phoneWidth]);

  useEffect(() => {
    const [outer, target] = [box.current, holder.current];

    if (outer === null || target === null) return undefined;

    const state = { alive: true };
    const begin = async (): Promise<void> => {
      try {
        const { startInLine } = await import('./live');
        const started = await startInLine(target, demo, () => theme.current, () => state.alive);

        if (started === null) return;
        if (!state.alive) {
          started.destroy();

          return;
        }
        editor.current = started;
        // The site theme may have changed while the editor was starting.
        started.theme.set(theme.current);
        setReady(true);
        readyRef.current?.();
      } catch (error) {
        console.error(`The ${demo} demo did not start.`, error);
      }
    };
    const near = new IntersectionObserver((entries) => {
      if (!entries[entries.length - 1].isIntersecting) return;
      near.disconnect();
      void begin();
    }, { rootMargin: NEAR });

    // A sideways row hides its far cards from the observer, so they watch the row.
    near.observe(outer.closest('[data-film-rail]') ?? outer);

    return () => {
      state.alive = false;
      near.disconnect();
      editor.current?.destroy();
      editor.current = null;
    };
  }, [demo]);

  return (
    <div ref={box} className={cn('f-live', ready && 'is-ready', className)} data-demo={demo} inert={still}>
      <div ref={fit} className="f-fit">
        <div ref={holder} />
      </div>
    </div>
  );
};
