import { useRef } from 'react';
import { Shot } from './Shot';
import type { DemoName } from './demos';
import { ease, mix, segment } from './scene-math';
import { useScene, type Scene } from './useScene';

interface TiltHeroProps {
  demo: DemoName;
  alt: string;
  className?: string;
  /** The headline and what sits under it. */
  children: React.ReactNode;
}

const PHONE = 640;
/** The room the flat picture leaves for the bar and the edge of the window. */
const ROOM = 118;

/** The picture lies back under the headline and stands up as the page scrolls. The stylesheet draws the first frame. */
const stand: Scene = (el, { p }) => {
  const text = el.querySelector<HTMLElement>('.f-hero-text');
  const shot = el.querySelector<HTMLElement>('.f-shot');

  if (text === null || shot === null) return;

  const t = ease(segment(p, 0, 0.62));
  const from = window.innerHeight * (window.innerWidth < PHONE ? 0.5 : 0.43);
  const full = Math.min(1.02, (window.innerHeight - ROOM) / shot.offsetHeight);

  text.style.opacity = String(1 - segment(p, 0.08, 0.36));
  text.style.transform = `translateY(${-p * window.innerHeight * 0.35}px)`;
  // Faded buttons must not catch a click or a Tab.
  text.style.visibility = p > 0.36 ? 'hidden' : '';
  shot.style.transform = `translateY(${mix(from, 14, t)}px) rotateX(${mix(34, 0, t)}deg) scale(${mix(0.86, full, t)})`;
};

export const TiltHero: React.FC<TiltHeroProps> = ({ demo, alt, className, children }) => {
  const ref = useRef<HTMLElement>(null);

  useScene(ref, stand);

  return (
    <section ref={ref} className={`f-pin f-hero ${className ?? ''}`} data-blok-testid="hero-content">
      <div className="f-stage">
        <div className="f-hero-text">{children}</div>
        <div className="f-persp">
          <Shot demo={demo} alt={alt} width={1000} phoneWidth={560} liveClassName="f-full" />
        </div>
      </div>
    </section>
  );
};
