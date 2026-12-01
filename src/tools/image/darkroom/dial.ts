import { registerLayer } from '../../../components/utils/dismissable-layer';

export interface DialOptions {
  min: number;
  max: number;
  value: number;
  /** Arrow key step. Default 1. */
  step?: number;
  /** Shift+arrow and PageUp/PageDown step. Default 5. */
  bigStep?: number;
  /** aria-label. */
  label: string;
  /** aria-valuetext. */
  valueText(v: number): string;
  /** Every change while dragging, and per key. */
  onInput(v: number): void;
  /** On pointerup, or 250 ms after the last key. */
  onCommit(v: number): void;
  /** Where a double-click goes, and the value that does not count as set. Default 0. */
  resetTo?: number;
  /** Shown after the number, like "°" or "%". */
  unit?: string;
  /** Name, track and number on one line, for a heading row. */
  inline?: boolean;
  /** A Shift drag lands on whole multiples of this. */
  shiftSnap?: number;
}

export type DialSetup = Pick<DialOptions, 'min' | 'max' | 'label' | 'valueText'> & { value: number };

export interface Dial {
  /** The slider itself. */
  el: HTMLElement;
  /** The slider plus the field for a typed value; mount this one. A text field may not sit inside a slider. */
  box: HTMLElement;
  /** Moves the dial without callbacks and drops a pending key commit. */
  set(v: number): void;
  /** Commits a pending key burst first, then swaps range, name and value. */
  configure(o: DialSetup): void;
  /** Commits a pending key burst now. Call before undo, Reset or Done. */
  flush(): void;
  destroy(): void;
}

export const KEY_COMMIT_MS = 250;
/** The thumb catches at zero within this share of the range. */
const DETENT = 0.012;
/** Half the thumb. The rail runs this far past the track at each end; darkroom.css uses the same number. */
const RAIL_OVERHANG = 7;

const el = (cls: string, role: string): HTMLElement => {
  const node = document.createElement('div');

  node.className = cls;
  node.setAttribute('data-role', role);

  return node;
};

const decimals = (n: number): number => (String(n).split('.')[1] ?? '').length;

/** A plus sign only where the range also goes below zero. */
const format = (v: number, signed: boolean): string => {
  const text = String(Math.abs(Math.round(v * 10) / 10));

  if (v > 0) return signed ? `+${text}` : text;

  // U+2212 minus: the hyphen reads too short next to digits.
  return v < 0 ? `−${text}` : '0';
};

export function createDial(o: DialOptions): Dial {
  const step = o.step ?? 1;
  const bigStep = o.bigStep ?? 5;
  const setup: DialSetup = { min: o.min, max: o.max, value: o.value, label: o.label, valueText: o.valueText };
  const st = { value: o.value, keyTimer: 0, pointerId: -1, startValue: 0 };
  const edit: { input: HTMLInputElement | null; unlayer: (() => void) | null } = { input: null, unlayer: null };

  const rest = o.resetTo ?? 0;
  const root = el('blok-darkroom__dial', 'dial');
  const head = el('blok-darkroom__dial-head', 'dial-head');
  const name = el('blok-darkroom__dial-name', 'dial-name');
  const label = el('blok-darkroom__dial-value', 'dial-value');
  const track = el('blok-darkroom__dial-track', 'dial-track');
  const zero = el('blok-darkroom__dial-zero', 'dial-zero');
  const fill = el('blok-darkroom__dial-fill', 'dial-fill');
  const thumb = el('blok-darkroom__dial-thumb', 'dial-thumb');

  root.setAttribute('role', 'slider');
  root.setAttribute('tabindex', '0');
  root.setAttribute('aria-orientation', 'horizontal');
  head.setAttribute('aria-hidden', 'true');
  track.setAttribute('aria-hidden', 'true');
  head.append(name, label);
  root.append(head, track);
  const box = el(`blok-darkroom__dial-box${o.inline === true ? ' blok-darkroom__dial-box--inline' : ''}`, 'dial-box');

  box.appendChild(root);

  const clamp = (v: number): number => Math.min(setup.max, Math.max(setup.min, v));
  // Rounds away float dust (0.1 + 0.2) so aria-valuenow and the saved value stay clean.
  const snap = (v: number): number => Number((Math.round(v / step) * step).toFixed(decimals(step)));
  const share = (v: number): number => (v - setup.min) / (setup.max - setup.min);
  /** Zero lies inside the range, so there is a notch to fill from and to catch at. */
  const throughZero = (): boolean => setup.min < 0 && setup.max > 0;
  const pct = (n: number): string => `${Number((n * 100).toFixed(3))}%`;

  const drawTrack = (): void => {
    track.replaceChildren(...(throughZero() ? [zero] : []), fill, thumb);
    zero.style.left = pct(share(0));
  };

  const render = (): void => {
    const at = share(st.value);
    const origin = share(0);

    root.setAttribute('aria-label', setup.label);
    root.setAttribute('aria-valuemin', String(setup.min));
    root.setAttribute('aria-valuemax', String(setup.max));
    root.setAttribute('aria-valuenow', String(st.value));
    root.setAttribute('aria-valuetext', setup.valueText(st.value));
    name.textContent = setup.label;
    label.textContent = `${format(st.value, setup.min < 0)}${o.unit ?? ''}`;
    label.toggleAttribute('data-set', st.value !== rest);
    thumb.style.left = pct(at);
    if (!throughZero()) {
      // From the rail's own start, which lies under the thumb's left half at the low end.
      fill.style.left = `${-RAIL_OVERHANG}px`;
      fill.style.width = `calc(${pct(at)} + ${RAIL_OVERHANG}px)`;

      return;
    }
    // The fill stops at the notch's edge (the notch is 2px wide), so the two never overlap.
    fill.style.left = at > origin ? `calc(${pct(origin)} + 1px)` : pct(at);
    // A width below zero computes to 0, so the fill is simply gone at rest.
    fill.style.width = `calc(${pct(Math.abs(at - origin))} - 1px)`;
  };

  const change = (v: number): boolean => {
    if (v === st.value) return false;
    st.value = v;
    render();
    o.onInput(v);

    return true;
  };

  const cancelKeyCommit = (): void => {
    window.clearTimeout(st.keyTimer);
    st.keyTimer = 0;
  };

  const flush = (): void => {
    if (st.keyTimer === 0) return;
    cancelKeyCommit();
    o.onCommit(st.value);
  };

  const keyTarget = (e: KeyboardEvent): number | null => {
    const small = e.shiftKey ? bigStep : step;

    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown': return st.value - small;
      case 'ArrowRight':
      case 'ArrowUp': return st.value + small;
      case 'PageUp': return st.value + bigStep;
      case 'PageDown': return st.value - bigStep;
      case 'Home': return 0;
      default: return null;
    }
  };

  // One step: drops a pending key burst, then commits the rest value at once.
  const resetToRest = (): void => {
    if (st.value === rest) return;
    flush();
    change(rest);
    o.onCommit(rest);
  };

  // Reads what a person types: a typographic minus, a plus sign, a decimal comma.
  const parse = (text: string): number | null => {
    const n = Number.parseFloat(text.trim().replace('−', '-').replace('+', '').replace(',', '.'));

    return Number.isFinite(n) ? n : null;
  };

  const closeEditor = (apply: boolean): void => {
    const input = edit.input;

    if (input === null) return;
    edit.input = null;
    edit.unlayer?.();
    edit.unlayer = null;
    const typed = apply ? parse(input.value) : null;

    input.remove();
    label.removeAttribute('data-editing');
    root.focus({ preventScroll: true });
    if (typed === null) return;
    flush();
    if (change(clamp(snap(typed)))) o.onCommit(st.value);
  };

  /** A field beside the slider, laid over the number: a text field may not sit inside a slider. */
  const openEditor = (seed: string): void => {
    if (edit.input !== null) return;
    flush();
    const input = document.createElement('input');

    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'blok-darkroom__dial-input';
    input.setAttribute('data-role', 'dial-input');
    input.setAttribute('aria-label', setup.label);
    input.value = seed;
    input.addEventListener('keydown', (e) => {
      // The darkroom reads Enter as Done and Cmd+Z as its own undo; both belong to the field now.
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        closeEditor(true);
      }
    });
    input.addEventListener('blur', () => closeEditor(true));
    edit.input = input;
    // Escape is caught at the document in the capture phase; this layer makes it cancel the edit, not the dialog.
    edit.unlayer = registerLayer({
      element: input,
      onDismiss: (reason) => closeEditor(reason !== 'escape'),
    });
    label.setAttribute('data-editing', '');
    box.appendChild(input);
    input.focus({ preventScroll: true });
    input.select();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (/^[\d.,+−-]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      openEditor(e.key);

      return;
    }
    const target = keyTarget(e);

    if (target === null) return;
    e.preventDefault();
    if (!change(clamp(snap(target)))) return;
    cancelKeyCommit();
    st.keyTimer = window.setTimeout(() => {
      st.keyTimer = 0;
      o.onCommit(st.value);
    }, KEY_COMMIT_MS);
  };

  const valueAt = (e: PointerEvent): number => {
    const r = track.getBoundingClientRect();
    const raw = clamp(snap(setup.min + Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))) * (setup.max - setup.min)));

    if (e.shiftKey && o.shiftSnap !== undefined) return clamp(Math.round(raw / o.shiftSnap) * o.shiftSnap);

    return throughZero() && Math.abs(raw) <= (setup.max - setup.min) * DETENT ? 0 : raw;
  };

  const onDown = (e: PointerEvent): void => {
    if (st.pointerId !== -1) return;
    // Only the track is a grip: the number opens the field on click.
    if (!(e.target instanceof Node) || !track.contains(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    flush();
    st.pointerId = e.pointerId;
    st.startValue = st.value;
    root.setPointerCapture?.(e.pointerId);
    root.setAttribute('data-held', '');
    e.preventDefault();
    root.focus({ preventScroll: true });
    // The thumb comes to the pointer at once.
    change(valueAt(e));
  };

  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== st.pointerId) return;
    change(valueAt(e));
  };

  // pointercancel ends the drag too, or a taken-over touch would never commit.
  const onEnd = (e: PointerEvent): void => {
    if (e.pointerId !== st.pointerId) return;
    st.pointerId = -1;
    root.removeAttribute('data-held');
    if (st.value !== st.startValue) o.onCommit(st.value);
  };

  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onEnd);
  root.addEventListener('pointercancel', onEnd);
  root.addEventListener('dblclick', resetToRest);
  const onLabelClick = (): void => openEditor(String(st.value));

  label.addEventListener('click', onLabelClick);
  drawTrack();
  render();

  return {
    el: root,
    box,
    set(v: number): void {
      cancelKeyCommit();
      st.value = v;
      render();
    },
    configure(next: DialSetup): void {
      flush();
      Object.assign(setup, next);
      st.value = next.value;
      drawTrack();
      render();
    },
    flush,
    destroy(): void {
      closeEditor(false);
      label.removeEventListener('click', onLabelClick);
      cancelKeyCommit();
      st.pointerId = -1;
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onEnd);
      root.removeEventListener('pointercancel', onEnd);
      root.removeEventListener('dblclick', resetToRest);
    },
  };
}
