import type { EmbedService, ServiceKind } from '../../../embed-services';
import { bare, inkOn } from './ink';
import { layWall } from './wall-layout';

export interface ServicesText {
  caption: string;
  captionOne: string;
  /** "{n} of {total}" */
  counter: string;
  kinds: Record<ServiceKind, string>;
  kindOne: Record<ServiceKind, string>;
}

const EASE = 'cubic-bezier(.22,1,.36,1)';
const CLOSE_EASE = 'cubic-bezier(.3,.7,.2,1)';

const out3 = (p: number): number => 1 - (1 - p) ** 3;
const out5 = (p: number): number => 1 - (1 - p) ** 5;
const clamp = (p: number): number => Math.max(0, Math.min(1, p));

/** A translate-and-scale that keeps a box of side `s`, scaled by `k`, centered on its own middle. */
const at = (x: number, y: number, s: number, k: number): string =>
  `translate(${(x + ((1 - k) * s) / 2).toFixed(2)}px, ${(y + ((1 - k) * s) / 2).toFixed(2)}px) scale(${k.toFixed(4)})`;

const need = <T extends Element>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);

  if (!found) {
    throw new Error(`The services card has no ${selector}`);
  }

  return found;
};

const stop = (el: Element): void => {
  if (typeof el.getAnimations === 'function') {
    el.getAnimations().forEach((animation) => animation.cancel());
  }
};

const px = (el: HTMLElement, name: string): number => parseFloat(el.style.getPropertyValue(name)) || 0;

interface Flight {
  tile: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  leaves: boolean;
  ends: number;
}

/**
 * Makes the rendered services card work: the kinds, the wall and the sheet.
 * Returns what undoes it.
 */
export const wireServices = (card: HTMLElement, services: readonly EmbedService[], text: ServicesText): (() => void) => {
  const wall = need<HTMLElement>(card, '.ec-wall');
  const line = need<HTMLElement>(card, '.ec-say');
  const idle = [...line.childNodes];
  const num = need<HTMLElement>(card, '.ec-num');
  const cap = need<HTMLElement>(card, '.nc-head h3');
  const kw = need<HTMLElement>(card, '.ec-kw');
  const sheet = need<HTMLElement>(card, '.es');
  const bg = need<HTMLElement>(sheet, '.es-bg');
  const g = need<HTMLElement>(sheet, '.es-g');
  const nm = need<HTMLElement>(sheet, '.es-nm');
  const closeButton = need<HTMLButtonElement>(sheet, '.es-x');
  const behind = [...card.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== sheet);
  const kinds = [...card.querySelectorAll<HTMLButtonElement>('.ec-kinds button')];
  const tiles = [...wall.querySelectorAll<HTMLButtonElement>('.ec-t')];
  const total = tiles.length;

  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Without the Web Animations API nothing can fly; every change lands at once.
  const still = reduced || typeof card.animate !== 'function';

  const listeners = new AbortController();
  const { signal } = listeners;
  const timers = new Set<number>();
  const frames = new Set<number>();
  let alive = true;

  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);

    timers.add(id);
  };
  const nextFrame = (fn: () => void): void => {
    const id = window.requestAnimationFrame(() => {
      frames.delete(id);
      fn();
    });

    frames.add(id);
  };

  const serviceOf = (tile: HTMLElement): EmbedService => services[Number(tile.dataset.i)];
  const tileIn = (target: EventTarget | null): HTMLButtonElement | null =>
    target instanceof Element ? target.closest<HTMLButtonElement>('.ec-t') : null;

  // ---- the big number
  let shown = total;
  let ready = false;

  const roll = (n: number): void => {
    if (!ready || n === shown) {
      return;
    }

    const down = n < shown;
    const old = [...num.querySelectorAll<HTMLElement>('.ec-n')];
    const next = document.createElement('span');

    shown = n;
    next.className = 'ec-n';
    next.textContent = String(n);
    num.append(next);
    num.style.width = `${next.offsetWidth}px`;
    num.setAttribute('aria-label', String(n));

    if (still) {
      old.forEach((o) => o.remove());

      return;
    }

    old.forEach((o) => {
      stop(o);
      o.animate({ transform: ['none', `translateY(${down ? 70 : -70}%)`], opacity: [1, 0] }, { duration: 170, easing: 'ease-in', fill: 'forwards' })
        .finished.then(() => o.remove())
        .catch(() => o.remove());
    });
    next.animate(
      { transform: [`translateY(${down ? -70 : 70}%)`, 'none'], opacity: [0, 1] },
      { duration: 420, delay: 90, easing: EASE, fill: 'backwards' },
    );
  };

  const measureNumber = (): void => {
    if (!alive) {
      return;
    }

    const first = num.querySelector<HTMLElement>('.ec-n');

    // The width is read while the number still takes its own room.
    num.style.width = `${first ? first.offsetWidth : 0}px`;
    num.classList.add('wired');
    ready = true;
  };

  if (typeof document.fonts === 'object' && document.fonts !== null && 'ready' in document.fonts) {
    void document.fonts.ready.then(measureNumber);
  } else {
    measureNumber();
  }

  // ---- the wall
  let kind = '';
  let layId = 0;

  const settle = (): void => {
    tiles.forEach((t) => {
      stop(t);
      t.classList.remove('jump');

      if (t.dataset.leaving) {
        delete t.dataset.leaving;
        t.style.pointerEvents = '';
        t.classList.add('off');
      }
    });
  };

  const lay = (fly = false): void => {
    const W = wall.clientWidth;
    const H = wall.clientHeight;
    const on = tiles.filter((t) => !kind || t.dataset.k === kind);
    const onSet = new Set<HTMLElement>(on);

    layId += 1;
    settle();

    const { size: sz, places, named, label, labelFont } = layWall(W, H, on.length);

    wall.style.setProperty('--lh', `${label}px`);
    wall.style.setProperty('--lf', `${labelFont}px`);
    wall.classList.toggle('named', named);
    line.style.visibility = named ? 'hidden' : '';

    const go = fly && !still;
    const wr = wall.getBoundingClientRect();
    const z = wr.width / wall.offsetWidth || 1;
    // Each kind button is the box its icons live in: they fly out of it and back into it.
    const box = new Map<string, [number, number]>();

    if (go) {
      kinds.forEach((b) => {
        if (!b.dataset.k) {
          return;
        }

        const r = b.getBoundingClientRect();

        box.set(b.dataset.k, [(r.left + r.width / 2 - wr.left) / z, (r.top + r.height / 2 - wr.top) / z]);
      });
    }

    const was = new Map(tiles.map((t) => [t, !t.classList.contains('off')]));
    const outs = tiles.filter((t) => was.get(t) && !onSet.has(t));
    const ins = on.filter((t) => !was.get(t));
    const count = (list: HTMLElement[]): Map<string, number> => {
      const tally = new Map<string, number>();

      list.forEach((t) => tally.set(t.dataset.k ?? '', (tally.get(t.dataset.k ?? '') ?? 0) + 1));

      return tally;
    };
    const nIn = count(ins);
    const nOut = count(outs);
    const kIn = new Map<string, number>();
    const kOut = new Map<string, number>();
    // Every flight is one transform-and-opacity animation per icon, so it runs off the main thread:
    // sizes are set once and the icon is scaled to look its old size.
    const flights: Flight[] = [];
    let q = 0;

    tiles.forEach((t) => {
      const show = onSet.has(t);
      const k = t.dataset.k ?? '';
      const home = box.get(k);

      if (!show && go && was.get(t) && home) {
        // Back into its box: gathers speed, shrinks, is gone on arrival.
        const x0 = px(t, '--x');
        const y0 = px(t, '--y');
        const s0 = px(t, '--s');
        const n = (kOut.get(k) ?? 0) + 1;
        const delay = (n - 1) * Math.min(10, 150 / (nOut.get(k) ?? 1));
        const hx = home[0] - s0 / 2;
        const hy = home[1] - s0 / 2;

        kOut.set(k, n);
        t.dataset.leaving = '1';
        t.style.pointerEvents = 'none';
        t.tabIndex = -1;
        t.style.transitionDelay = '';
        flights.push({
          tile: t,
          frames: Array.from({ length: 9 }, (_, i) => {
            const p = i / 8;

            return {
              offset: p,
              transform: at(x0 + (hx - x0) * p * p, y0 + (hy - y0) * p ** 2.8, s0, 1 - 0.9 * p ** 1.6),
              opacity: i < 7 ? 1 : (8 - i) / 2,
            };
          }),
          options: { duration: 330, delay, fill: 'both' },
          leaves: true,
          ends: delay + 330,
        });

        return;
      }

      const x0 = px(t, '--x');
      const y0 = px(t, '--y');
      const s0 = px(t, '--s');

      t.classList.toggle('off', !show);
      t.tabIndex = show ? 0 : -1;
      t.style.transitionDelay = show && !go ? `${Math.min(q, 24) * 9}ms` : '';

      if (!show) {
        return;
      }

      const [x, y] = places[q];

      if (go) {
        t.classList.add('jump');
      }

      t.style.setProperty('--s', `${sz}px`);
      t.style.setProperty('--x', `${x}px`);
      t.style.setProperty('--y', `${y}px`);
      q += 1;

      if (!go) {
        return;
      }

      if (was.get(t)) {
        // An icon that stays travels while it is small: it moves first and grows after, or shrinks first and moves after.
        if (Math.abs(x - x0) + Math.abs(y - y0) + Math.abs(sz - s0) < 0.5) {
          return;
        }

        const grows = sz > s0;
        const k0 = s0 / sz;
        const delay = (outs.length ? 90 : 0) + Math.min(q, 24) * 7;

        flights.push({
          tile: t,
          frames: Array.from({ length: 15 }, (_, i) => {
            const ms = (i / 14) * 690;
            const m = out3(clamp((ms - (grows ? 0 : 110)) / 500));
            const grown = out3(clamp((ms - (grows ? 190 : 0)) / 500));
            const scale = k0 + (1 - k0) * grown;

            // The icon's top-left corner is pinned, as when its width eased.
            return {
              offset: i / 14,
              transform: `translate(${(x0 + (x - x0) * m).toFixed(2)}px, ${(y0 + (y - y0) * m).toFixed(2)}px) scale(${scale.toFixed(4)})`,
            };
          }),
          options: { duration: 690, delay, fill: 'backwards' },
          leaves: false,
          ends: delay + 690,
        });

        return;
      }

      if (!home) {
        return;
      }

      // Out of its box: one after another, growing on the way, slowing into its place.
      const n = (kIn.get(k) ?? 0) + 1;
      const delay = (outs.length ? 170 : 0) + (n - 1) * Math.min(18, 340 / (nIn.get(k) ?? 1));
      const hx = home[0] - sz / 2;
      const hy = home[1] - sz / 2;

      kIn.set(k, n);
      flights.push({
        tile: t,
        frames: Array.from({ length: 11 }, (_, i) => {
          const p = i / 10;

          return {
            offset: p,
            transform: at(hx + (x - hx) * out3(p), hy + (y - hy) * out5(p), sz, 0.1 + 0.9 * out5(p)),
            opacity: Math.min(1, i / 1.5),
          };
        }),
        options: { duration: 620, delay, fill: 'backwards' },
        leaves: false,
        ends: delay + 620,
      });
    });

    if (!go) {
      return;
    }

    // Sizes are in; start every flight together, then let eases work again.
    const mine = layId;
    const gone: Array<[HTMLElement, Animation]> = [];
    let end = 0;

    flights.forEach(({ tile, frames: keyframes, options, leaves, ends }) => {
      const animation = tile.animate(keyframes, options);

      if (leaves) {
        gone.push([tile, animation]);
        end = Math.max(end, ends);
      }
    });
    nextFrame(() =>
      tiles.forEach((t) => {
        if (!t.dataset.leaving) {
          t.classList.remove('jump');
        }
      }),
    );

    if (!gone.length) {
      return;
    }

    // The icons that left are put away in one go: every class first, then every animation, so styles are worked out once.
    later(() => {
      if (mine !== layId) {
        return;
      }

      gone.forEach(([t]) => {
        delete t.dataset.leaving;
        t.style.pointerEvents = '';
        t.classList.add('jump', 'off');
      });
      gone.forEach(([, animation]) => animation.cancel());
      nextFrame(() => gone.forEach(([t]) => t.classList.remove('jump')));
    }, end + 30);
  };

  const layStill = (): void => {
    wall.classList.add('still');
    lay();
    wall.getBoundingClientRect();
    nextFrame(() => wall.classList.remove('still'));
  };

  // ---- the sheet
  let cur: HTMLButtonElement | null = null;
  let busy = 0;

  const onTiles = (): HTMLButtonElement[] => tiles.filter((t) => !t.classList.contains('off') && !t.dataset.leaving);
  const zoomOf = (): number => card.getBoundingClientRect().width / card.offsetWidth || 1;
  const rel = (el: Element): { x: number; y: number; w: number; h: number } => {
    const z = zoomOf();
    const a = el.getBoundingClientRect();
    const b = sheet.getBoundingClientRect();

    return { x: (a.left - b.left) / z, y: (a.top - b.top) / z, w: a.width / z, h: a.height / z };
  };
  const iconOf = (tile: HTMLElement): HTMLElement => need<HTMLElement>(tile, '.app');

  // Name, kind, the sample link and the address Blok's matcher resolves it to.
  const fill = (tile: HTMLButtonElement): void => {
    const service = serviceOf(tile);
    const kindIcon = kinds.find((b) => b.dataset.k === service.kind)?.querySelector('svg');
    const row = need<HTMLElement>(sheet, '.es-k');
    const list = onTiles();

    sheet.setAttribute('aria-label', service.title);
    nm.textContent = service.title;
    row.replaceChildren(...(kindIcon ? [kindIcon.cloneNode(true)] : []), text.kindOne[service.kind]);
    need<HTMLElement>(sheet, '.es-a').textContent = bare(service.link);
    need<HTMLElement>(sheet, '.es-b').textContent = bare(service.src);
    g.replaceChildren(iconOf(tile).cloneNode(true));
    need<HTMLElement>(sheet, '.es-nav i').textContent = text.counter
      .replace('{n}', String(list.indexOf(tile) + 1))
      .replace('{total}', String(list.length));
  };

  const dress = (tile: HTMLButtonElement): string => {
    const { hex } = serviceOf(tile);

    fill(tile);
    sheet.style.setProperty('--ink', inkOn(hex));
    // The name is set as large as the column allows.
    nm.style.fontSize = '';

    const room = nm.parentElement ? nm.parentElement.clientWidth : 0;

    if (nm.scrollWidth > room) {
      const full = parseFloat(getComputedStyle(nm).fontSize) || 104;

      // Never under 40px at the full 104px; the floor shrinks with the size a narrow card starts from.
      nm.style.fontSize = `${Math.max((full * 40) / 104, Math.floor((full * room) / nm.scrollWidth))}px`;
    }

    return hex;
  };

  const pour = (x: number, y: number, color: string, ms: number): void => {
    const i = document.createElement('i');
    const R = Math.hypot(Math.max(x, sheet.offsetWidth - x), Math.max(y, sheet.offsetHeight - y)) + 4;
    const drain = (): void => {
      while (i.previousSibling) {
        i.previousSibling.remove();
      }
    };

    i.style.background = color;
    bg.append(i);

    if (still) {
      drain();

      return;
    }

    i.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: ms, easing: EASE, fill: 'both' })
      .finished.then(drain)
      .catch(() => {});
  };

  const setBehind = (inert: boolean): void => behind.forEach((el) => el.toggleAttribute('inert', inert));

  const open = (tile: HTMLButtonElement): void => {
    const mine = ++busy;

    cur = tile;
    tiles.forEach((t) => t.classList.remove('gone'));

    const hex = dress(tile);
    const r = rel(iconOf(tile));

    bg.replaceChildren();
    sheet.classList.remove('sw');
    sheet.classList.add('on');
    pour(r.x + r.w / 2, r.y + r.h / 2, hex, 680);
    stop(g);

    if (!still) {
      const to = rel(g);

      tile.classList.add('gone');
      g.animate(
        { transform: [`translate(${r.x - to.x}px, ${r.y - to.y}px) scale(${r.w / to.w})`, 'none'] },
        { duration: 680, easing: EASE, fill: 'both' },
      );
      later(() => {
        if (mine === busy) {
          tile.classList.remove('gone');
        }
      }, 700);
    }

    setBehind(true);
    closeButton.focus({ preventScroll: true });
  };

  const close = (): void => {
    if (!cur) {
      return;
    }

    const tile = cur;
    const mine = ++busy;
    const put = (): void => {
      tile.classList.remove('gone');

      if (mine !== busy) {
        return;
      }

      sheet.classList.remove('on', 'sw');
      bg.replaceChildren();
      stop(g);
    };

    cur = null;
    setBehind(false);

    if (still) {
      put();
    } else {
      const r = rel(iconOf(tile));
      const x = r.x + r.w / 2;
      const y = r.y + r.h / 2;
      const R = Math.hypot(sheet.offsetWidth, sheet.offsetHeight);
      const timing: KeyframeAnimationOptions = { duration: 400, easing: CLOSE_EASE, fill: 'both' };

      stop(g);

      const to = rel(g);
      const last = bg.lastElementChild;

      sheet.classList.add('sw');
      tile.classList.add('gone');
      g.animate({ transform: ['none', `translate(${r.x - to.x}px, ${r.y - to.y}px) scale(${r.w / to.w})`] }, timing);

      while (last && last.previousSibling) {
        last.previousSibling.remove();
      }

      if (last) {
        // The color goes back into the icon it came out of.
        last
          .animate({ clipPath: [`circle(${R}px at ${x}px ${y}px)`, `circle(${r.w * 0.4}px at ${x}px ${y}px)`] }, timing)
          .finished.then(put)
          .catch(() => {});
      } else {
        put();
      }
    }

    tile.focus({ preventScroll: true });
  };

  const step = (d: number, button?: Element): void => {
    if (!cur) {
      return;
    }

    const list = onTiles();
    const tile = list[(list.indexOf(cur) + d + list.length) % list.length];
    const mine = ++busy;
    const from = rel(button ?? need<HTMLElement>(sheet, `.es-nav button[data-d="${d}"]`));

    cur = tile;
    sheet.classList.add('sw');
    later(
      () => {
        if (mine !== busy) {
          return;
        }

        // The next color pours from under the pressed arrow.
        pour(from.x + from.w / 2, from.y + from.h / 2, dress(tile), 620);
        sheet.classList.remove('sw');
        stop(g);

        if (!still) {
          g.animate({ transform: [`translateX(${d * 34}px)`, 'none'], opacity: [0, 1] }, { duration: 420, easing: EASE });
        }
      },
      still ? 0 : 100,
    );
  };

  // ---- the kinds
  const setKind = (k: string): void => {
    kind = k;
    kinds.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    lay(true);

    const n = k ? tiles.filter((t) => t.dataset.k === k).length : total;
    const names = n === 1 ? text.kindOne : text.kinds;
    const word = k in names ? names[k as ServiceKind].toLowerCase() : '';

    roll(n);
    cap.textContent = n === 1 ? text.captionOne : text.caption;
    // The kind is named beside the number; the caption keeps its lines, so nothing under it moves.
    kw.classList.add('out');
    later(
      () => {
        if (kind !== k) {
          return;
        }

        kw.textContent = word;

        if (word) {
          kw.classList.remove('out');
        }
      },
      still ? 0 : 110,
    );
  };

  kinds.forEach((b) => b.addEventListener('click', () => setKind(b.dataset.k ?? ''), { signal }));

  const tell = (tile: HTMLElement): void => {
    const name = document.createElement('span');

    name.className = 'ec-name';
    name.textContent = serviceOf(tile).title;
    line.replaceChildren(name);
  };
  const onPoint = (e: Event): void => {
    const tile = tileIn(e.target);

    if (tile) {
      tell(tile);
    }
  };

  wall.addEventListener('pointerover', onPoint, { signal });
  wall.addEventListener('focusin', onPoint, { signal });
  wall.addEventListener('pointerleave', () => line.replaceChildren(...idle), { signal });
  wall.addEventListener(
    'click',
    (e) => {
      const tile = tileIn(e.target);

      if (tile) {
        open(tile);
      }
    },
    { signal },
  );
  closeButton.addEventListener('click', close, { signal });
  sheet.querySelectorAll<HTMLButtonElement>('.es-nav button').forEach((b) => {
    b.addEventListener('click', () => step(Number(b.dataset.d), b), { signal });
  });
  // The slider must not be dragged from inside the sheet.
  sheet.addEventListener('pointerdown', (e) => e.stopPropagation(), { signal });
  sheet.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        close();
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      }

      if (e.key === 'Tab') {
        // Focus stays among the sheet's own buttons while it is open.
        const stops = [...sheet.querySelectorAll<HTMLButtonElement>('button')];
        const here = stops.findIndex((b) => b === document.activeElement);

        e.preventDefault();
        stops[(here + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus({ preventScroll: true });
      }

      e.stopPropagation();
    },
    { signal },
  );
  // Focus can be outside the sheet (a click on the page): its keys still reach it.
  document.addEventListener(
    'keydown',
    (e) => {
      if (!cur || !(e.target instanceof Node) || sheet.contains(e.target)) {
        return;
      }

      if (e.key === 'Escape') {
        close();

        return;
      }

      const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]');
      const arrow = e.key === 'ArrowRight' || e.key === 'ArrowLeft';

      if (arrow && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        step(e.key === 'ArrowRight' ? 1 : -1);
      }
    },
    { capture: true, signal },
  );

  layStill();

  let seen = `${wall.clientWidth}x${wall.clientHeight}`;
  const sizes = new ResizeObserver(() => {
    const now = `${wall.clientWidth}x${wall.clientHeight}`;

    if (now === seen) {
      return;
    }

    seen = now;
    layStill();
  });

  sizes.observe(wall);

  return () => {
    alive = false;
    listeners.abort();
    sizes.disconnect();
    timers.forEach((id) => window.clearTimeout(id));
    frames.forEach((id) => window.cancelAnimationFrame(id));
    settle();
    setBehind(false);
    sheet.classList.remove('on', 'sw');
    bg.replaceChildren();
    stop(g);
  };
};
