import { SPEED_PEGS, nearestPeg } from './speed-scale';

export interface PegWire {
  element: HTMLElement;
  /** The real range input. It takes the keyboard; the wire takes the pointer. */
  slider: HTMLInputElement;
  /** Rest the bead on the peg nearest to this speed. */
  sync(rate: number): void;
  destroy(): void;
}

export interface PegWireOptions {
  label: string;
  onRate(rate: number): void;
}

// The first and last pegs sit a bead's half-width in, so the bead stays inside the box.
// video.css uses the same 7px.
const EDGE = 7;
const LAST = SPEED_PEGS.length - 1;

const piece = (className: string, role?: string): HTMLSpanElement => {
  const span = document.createElement('span');

  span.className = `blok-video-controls__${className}`;
  if (role) span.setAttribute('data-role', role);

  return span;
};

/**
 * The speed control: a bead on a wire with a peg at each preset. The bead is
 * only ever on a peg. A press or a drag jumps it to the nearest one.
 */
export const createPegWire = ({ label, onRate }: PegWireOptions): PegWire => {
  const element = document.createElement('div');

  element.className = 'blok-video-controls__peg-wire';
  element.setAttribute('data-role', 'peg-wire');
  // Every slider in the player reads left to right, in RTL too.
  element.dir = 'ltr';

  const pegs = SPEED_PEGS.map((rate, index) => {
    const peg = piece('peg', 'peg');

    peg.setAttribute('data-rate', String(rate));
    peg.style.setProperty('--blok-speed-at', String(index / LAST));

    return peg;
  });

  const slider = document.createElement('input');

  slider.type = 'range';
  slider.dir = 'ltr';
  slider.className = 'blok-video-controls__peg-slider';
  slider.setAttribute('data-role', 'speed-slider');
  slider.min = '0';
  slider.max = String(LAST);
  slider.step = '1';
  slider.setAttribute('aria-label', label);

  // The slider comes first: video.css rings the bead with a sibling selector.
  element.append(slider);
  [piece('peg-dim'), piece('peg-lit'), ...pegs, piece('peg-bead', 'peg-bead')].forEach((part) => {
    part.setAttribute('aria-hidden', 'true');
    element.append(part);
  });

  const state = { index: -1, held: false };

  const sync = (rate: number): void => {
    const index = SPEED_PEGS.indexOf(nearestPeg(rate));

    state.index = index;
    element.style.setProperty('--blok-speed-at', String(index / LAST));
    pegs.forEach((peg, at) => peg.toggleAttribute('data-passed', at <= index));
    slider.value = String(index);
    slider.setAttribute('aria-valuetext', `${SPEED_PEGS[index]}×`);
  };

  const pick = (index: number): void => {
    if (index !== state.index) onRate(SPEED_PEGS[index]);
  };
  const pegAt = (clientX: number): number => {
    const rect = element.getBoundingClientRect();
    const span = rect.width - 2 * EDGE;

    if (span <= 0) return Math.max(0, state.index);

    return Math.min(LAST, Math.max(0, Math.round(((clientX - rect.left - EDGE) / span) * LAST)));
  };

  const onDown = (event: PointerEvent): void => {
    if (event.button > 0) return;
    state.held = true;
    // jsdom has no pointer capture.
    if (event.pointerId !== undefined) element.setPointerCapture?.(event.pointerId);
    pick(pegAt(event.clientX));
  };
  const onMove = (event: PointerEvent): void => {
    if (state.held) pick(pegAt(event.clientX));
  };
  const onUp = (): void => { state.held = false; };
  const onInput = (): void => pick(Number(slider.value));

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onUp);
  slider.addEventListener('input', onInput);

  const destroy = (): void => {
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onUp);
    slider.removeEventListener('input', onInput);
  };

  return { element, slider, sync, destroy };
};
