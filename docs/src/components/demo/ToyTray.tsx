import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '@/lib/utils';
import { spring } from './spring';

const GRIP = (
  <svg className="ty-grip" viewBox="0 0 20 20" aria-hidden="true">
    <g fill="currentColor">
      <circle cx="7.5" cy="5" r="1.5" /><circle cx="12.5" cy="5" r="1.5" />
      <circle cx="7.5" cy="10" r="1.5" /><circle cx="12.5" cy="10" r="1.5" />
      <circle cx="7.5" cy="15" r="1.5" /><circle cx="12.5" cy="15" r="1.5" />
    </g>
  </svg>
);

const cells = (n: number) => Array.from({ length: n }, (_, k) => <i key={k} />);

/** Each job's color and the big drawing in its middle, in the order of the jobs. */
const TOYS: { hue: string; art: React.ReactNode }[] = [
  { hue: 'honey', art: <span className="ty-key">/</span> },
  { hue: 'berry', art: <span className="ty-dots">{cells(6)}</span> },
  { hue: 'sky', art: <><span className="ty-table">{cells(9)}</span><span className="ty-cols">{cells(2)}</span></> },
  {
    hue: 'fern',
    art: (
      <svg className="ty-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      </svg>
    ),
  },
  { hue: 'tang', art: <span className="ty-brace">{'{ }'}</span> },
];

/** Release speed is capped, so a hard flick still settles in a moment. */
const MAX_SPEED = 1200;

type Box = { x: number; y: number; w: number; h: number };
// Layout boxes ignore transforms, so hit tests and FLIP starts never read a block mid-glide.
const box = (el: HTMLElement): Box => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });

/**
 * The jobs as colored blocks. Grab one and drag it: the others glide aside and it settles
 * into its new place. The first two places are wide, whichever blocks sit there.
 */
export const ToyTray: React.FC<{ items: { title: string; desc: string }[] }> = ({ items }) => {
  const [order, setOrder] = useState(() => items.map((_, k) => k));
  const [held, setHeld] = useState<number | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const trayRef = useRef<HTMLDivElement>(null);
  const shift = useRef(new Map<HTMLElement, [number, number]>());
  const stops = useRef(new Map<HTMLElement, () => void>());

  const put = (el: HTMLElement, x: number, y: number): void => {
    shift.current.set(el, [x, y]);
    el.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
  };

  const glide = (el: HTMLElement, vx = 0, vy = 0, done?: () => void): void => {
    stops.current.get(el)?.();
    const [x0, y0] = shift.current.get(el) ?? [0, 0];
    let x = x0;
    let y = y0;
    let landed = 0;
    const fin = (): void => {
      landed += 1;
      if (landed === 2) done?.();
    };
    const a = spring(x0, 0, vx, (v) => { x = v; put(el, x, y); }, fin);
    const b = spring(y0, 0, vy, (v) => { y = v; put(el, x, y); }, fin);
    stops.current.set(el, () => { a(); b(); });
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>, item: number): void => {
    const tray = trayRef.current;
    if (!tray || event.button !== 0) return;
    event.preventDefault();
    const el = event.currentTarget;
    stops.current.get(el)?.();
    const b0 = box(el);
    const [sx, sy] = shift.current.get(el) ?? [0, 0];
    const p0 = tray.getBoundingClientRect();
    // Where it was grabbed, as a share of its size: it stays under the finger when it changes width.
    const fx = (event.clientX - p0.left - b0.x - sx) / (b0.w || 1);
    const fy = (event.clientY - p0.top - b0.y - sy) / (b0.h || 1);
    let lx = event.clientX;
    let ly = event.clientY;
    let vx = 0;
    let vy = 0;
    let lt = performance.now();
    setHeld(item);

    const follow = (): void => {
      const p = tray.getBoundingClientRect();
      const b = box(el);
      put(el, lx - p.left - fx * b.w - b.x, ly - p.top - fy * b.h - b.y);
    };

    const move = (ev: PointerEvent): void => {
      const now = performance.now();
      const dt = Math.max(8, now - lt);
      vx = ((ev.clientX - lx) / dt) * 1000;
      vy = ((ev.clientY - ly) / dt) * 1000;
      lx = ev.clientX;
      ly = ev.clientY;
      lt = now;
      const p = tray.getBoundingClientRect();
      const px = lx - p.left;
      const py = ly - p.top;
      const kids = [...tray.children] as HTMLElement[];
      const over = kids.find((c) => {
        if (c === el) return false;
        const b = box(c);
        return px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h;
      });
      if (over) {
        const before = new Map(kids.map((c) => [c, box(c)]));
        const next = [...orderRef.current];
        const [moved] = next.splice(kids.indexOf(el), 1);
        next.splice(kids.indexOf(over), 0, moved);
        flushSync(() => setOrder(next));
        // Every block that changed place starts from where it was and glides to its new place.
        for (const c of kids) {
          if (c === el) continue;
          const o = before.get(c);
          const n = box(c);
          const [x, y] = shift.current.get(c) ?? [0, 0];
          if (o && (o.x !== n.x || o.y !== n.y)) {
            put(c, o.x - n.x + x, o.y - n.y + y);
            glide(c);
          }
        }
      }
      follow();
    };

    const up = (): void => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      const fresh = performance.now() - lt < 80;
      const cap = (v: number) => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v));
      // The release speed carries into the settle; the spring still lands it once.
      glide(el, fresh ? cap(vx) : 0, fresh ? cap(vy) : 0, () => setHeld(null));
    };

    // On the window: moving the block in the DOM drops its pointer capture.
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  return (
    <div ref={trayRef} className="ty-tray">
      {order.map((item, place) => (
        <div
          key={item}
          className={cn('tile wash ty', place < 2 && 'wide', held === item && 'held')}
          data-hue={TOYS[item]?.hue}
          onPointerDown={(event) => onPointerDown(event, item)}
        >
          <div className="ty-top">
            <h3>{items[item]?.title}</h3>
            {GRIP}
          </div>
          <div className="ty-art" aria-hidden="true">{TOYS[item]?.art}</div>
          <p>{items[item]?.desc}</p>
        </div>
      ))}
    </div>
  );
};
