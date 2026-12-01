import { IconChevronLeft16, IconChevronRight16 } from '../../../components/icons';
import { createSpring, type SpringClock } from '../../../components/utils/spring';
import type { I18nInstance } from '../../../components/utils/tools';
import type { Geometry } from '../geometry';
import { tr } from '../i18n';
import type { Size } from './camera';
import { cameraPlane, fitCameraPlane } from './motion';

export interface CompareOptions {
  url: string;
  i18n?: I18nInstance;
  clock?: SpringClock;
  reducedMotion?: () => boolean;
}

/** The darkroom's view: the crop frame's box and the camera that shows the photo in it. */
export interface CompareView {
  x: number; y: number; w: number; h: number;
  /** 0 for a rectangle, 1 for a circle or oval. */
  round: number;
  spin: number;
  tx: number; ty: number; s: number;
}

export interface Compare {
  /** Mount these after the crop frame, in this order. */
  els: HTMLElement[];
  /** The handle on the line. A press on it starts a drag. */
  grip: HTMLElement;
  /** True from the moment it is turned on until it is turned off. */
  readonly on: boolean;
  /** On: the line sweeps in from the left edge to the middle. Off: it sweeps back out. */
  set(on: boolean): void;
  /** Off at once, with no sweep. For when there is nothing left to compare. */
  hide(): void;
  /** Eases the line to a share of the frame's width, 0 at the left edge. */
  aim(share: number): void;
  centre(): void;
  hold(held: boolean): void;
  paint(v: CompareView): void;
  /** Sizes the original like the photo. Call when the photo loads or takes a quarter turn. */
  fit(natural: Size, geometry: Geometry): void;
  /** The photo's own turn, copied onto the original. */
  turn(transform: string): void;
  destroy(): void;
}

const MIDDLE = 0.5;
const KEY_STEP = 0.05;
/** A label needs its own width plus this much clear of the line. Twice its 12px inset in darkroom.css. */
const TAG_ROOM = 24;

const el = (cls: string, role: string): HTMLElement => {
  const node = document.createElement('div');

  node.className = cls;
  node.setAttribute('data-role', role);

  return node;
};

/**
 * A line across the picture: the original on its left, the edited picture on its right.
 * A view only. It never changes the photo.
 */
export function createCompare(o: CompareOptions): Compare {
  const st = { on: false, share: 0, view: null as CompareView | null };
  const box = el('blok-darkroom__compare', 'compare');
  const clip = el('blok-darkroom__compare-clip', 'compare-clip');
  const line = el('blok-darkroom__compare-line', 'compare-line');
  const grip = el('blok-darkroom__compare-grip', 'compare-grip');
  const tags = el('blok-darkroom__compare-tags', 'compare-tags');
  const original = el('blok-darkroom__compare-tag', 'compare-tag');
  const edited = el('blok-darkroom__compare-tag', 'compare-tag');
  const img = document.createElement('img');

  img.alt = '';
  img.draggable = false;
  img.src = o.url;
  // No look and no marks: this is the picture as it came.
  const plane = cameraPlane(img, null, { rotation: 0, flipX: false, straighten: 0 });

  plane.classList.add('blok-darkroom__photo');
  clip.appendChild(plane);
  box.append(clip, line);
  box.setAttribute('aria-hidden', 'true');
  original.textContent = tr(o.i18n, 'tools.image.filterNone');
  original.setAttribute('data-side', 'start');
  edited.textContent = tr(o.i18n, 'tools.image.compareEdited');
  edited.setAttribute('data-side', 'end');
  tags.append(original, edited);
  tags.setAttribute('aria-hidden', 'true');
  grip.innerHTML = `${IconChevronLeft16}${IconChevronRight16}`;
  grip.setAttribute('role', 'slider');
  grip.setAttribute('aria-label', tr(o.i18n, 'tools.image.compareOriginal'));
  grip.setAttribute('aria-valuemin', '0');
  grip.setAttribute('aria-valuemax', '100');
  grip.tabIndex = 0;
  const all = [box, grip, tags];

  const show = (shown: boolean): void => all.forEach((n) => n.toggleAttribute('hidden', !shown));
  const pct = (share: number): string => `${Number((share * 100).toFixed(3))}%`;

  const place = (): void => {
    const v = st.view;

    line.style.left = pct(st.share);
    clip.style.clipPath = `inset(0 ${pct(1 - st.share)} 0 0)`;
    grip.setAttribute('aria-valuenow', String(Math.round(st.share * 100)));
    if (v === null) return;
    grip.style.transform = `translate(${v.x + v.w * st.share}px, ${v.y + v.h / 2}px)`;
    original.toggleAttribute('data-off', v.w * st.share < original.offsetWidth + TAG_ROOM);
    edited.toggleAttribute('data-off', v.w * (1 - st.share) < edited.offsetWidth + TAG_ROOM);
  };

  const sweep = createSpring<'p'>({
    from: { p: 0 },
    clock: o.clock,
    reducedMotion: o.reducedMotion,
    onUpdate: (v) => {
      st.share = Math.min(1, Math.max(0, v.p));
      place();
    },
    // The sweep out has landed.
    onSettle: () => { if (!st.on) show(false); },
  });

  const onKey = (e: KeyboardEvent): void => {
    const step = { ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP, ArrowRight: KEY_STEP, ArrowUp: KEY_STEP }[e.key];

    if (step === undefined) return;
    e.preventDefault();
    // Not for the darkroom behind: its arrows move the crop.
    e.stopPropagation();
    sweep.to({ p: Math.min(1, Math.max(0, st.share + step)) });
  };

  grip.addEventListener('keydown', onKey);
  show(false);
  place();

  return {
    els: all,
    grip,
    get on(): boolean { return st.on; },
    set(on: boolean): void {
      if (on === st.on) return;
      st.on = on;
      if (!on) {
        sweep.to({ p: 0 });

        return;
      }
      show(true);
      sweep.jump({ p: 0 });
      sweep.to({ p: MIDDLE });
    },
    hide(): void {
      st.on = false;
      sweep.jump({ p: 0 });
      show(false);
    },
    aim(share: number): void {
      sweep.to({ p: Math.min(1, Math.max(0, share)) });
    },
    centre(): void {
      sweep.to({ p: MIDDLE });
    },
    hold(held: boolean): void {
      grip.toggleAttribute('data-held', held);
    },
    paint(v: CompareView): void {
      const frame = v.spin === 0 ? `translate(${v.x}px, ${v.y}px)` : `translate(${v.x}px, ${v.y}px) rotate(${v.spin}deg)`;

      st.view = v;
      for (const n of [box, tags]) {
        n.style.transform = frame;
        n.style.width = `${v.w}px`;
        n.style.height = `${v.h}px`;
      }
      // darkroom.css reads it; the crop frame sets the same property on itself.
      box.style.setProperty('--blok-radius-darkroom-frame', `${v.round * 50}%`);
      // The box already sits on the frame, so the camera is taken from the frame's corner.
      plane.style.transform = `translate(${v.tx - v.x}px, ${v.ty - v.y}px) scale(${v.s})`;
      place();
    },
    fit(natural: Size, geometry: Geometry): void {
      fitCameraPlane(plane, img, natural, geometry);
    },
    turn(transform: string): void {
      img.style.transform = transform;
    },
    destroy(): void {
      sweep.stop();
      grip.removeEventListener('keydown', onKey);
    },
  };
}
