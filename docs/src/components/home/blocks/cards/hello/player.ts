import { GREETINGS, isRtl } from './greetings';
import { loadFace } from './faces';
import { brushInk, centerInk, inkBounds, penBrush, penInk } from './pen';

export interface HelloPlayerOptions {
  /** The room the greeting is centered in. */
  box: HTMLElement;
  /** The element that holds the written greeting and carries its face, language and name. */
  word: HTMLElement;
  /** Reduced motion: each greeting shows whole, with no writing. */
  still: boolean;
}

export interface HelloPlayer {
  /** The card came on screen or left it. Nothing is fetched or written before the first `true`. */
  setVisible: (visible: boolean) => void;
  /** Writes the next greeting now. */
  next: () => void;
  stop: () => void;
}

/** A written greeting stays this long before it fades. */
const HOLD = 1700;
/** The fade lasts .35s in the stylesheet; the next greeting starts once it is over. */
const FADE = 420;
const STILL_HOLD = 2600;
const STILL_FADE = 400;
/** The pen is sharper than the screen needs past this size, and slower to work out. */
const MAX_PEN_PX = 380;

/** Writes "Hello" in one language after another, with a pen, into `word`. */
export const startHello = ({ box, word, still }: HelloPlayerOptions): HelloPlayer => {
  let k = -1, turn = 0, visible = false, started = false, stopped = false, frame = 0;
  let timers: number[] = [];
  // What to do when the card is back on screen, and how to work that out when it leaves.
  let resume: (() => void) | null = null, pause: (() => void) | null = null;

  const clear = (): void => {
    timers.forEach((id) => window.clearTimeout(id));
    timers = [];
    window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const later = (fn: () => void, ms: number): void => { timers.push(window.setTimeout(fn, ms)); };

  const next = async (): Promise<void> => {
    if (stopped) return;
    clear(); resume = null; pause = null;
    k = (k + 1) % GREETINGS.length; turn += 1;

    const mine = turn, { code, word: text, face } = GREETINGS[k];
    const stale = (): boolean => stopped || mine !== turn;

    word.dataset.f = face; word.lang = code; word.setAttribute('aria-label', text);
    await loadFace(face);
    if (stale()) return;

    const cs = getComputedStyle(word), size = parseFloat(cs.fontSize) || 16, sharp = Math.min(2, window.devicePixelRatio || 1);
    const ink = await penInk(text, face, cs.fontFamily, isRtl(code), `${cs.fontStyle} ${cs.fontWeight}`, Math.min(MAX_PEN_PX, size * sharp)).catch(() => null);

    if (!ink || stale()) return;
    ink.bounds = ink.bounds ?? inkBounds(ink);

    const at = centerInk(ink, ink.bounds, size, box.clientWidth || Infinity), pen = penBrush(ink, cs.color), cv = pen.canvas;

    cv.style.cssText = `width:${at.width}px;height:${at.height}px;margin:0px ${at.marginX}px;transform:translate(${at.shiftX}px, ${at.shiftY}px)`;
    cv.setAttribute('aria-hidden', 'true');
    word.classList.remove('out'); word.replaceChildren(cv);

    // Write, hold, then fade. Ink does not un-write.
    const rest = (hold: number, fade: number): void => {
      let faded = false;

      void loadFace(GREETINGS[(k + 1) % GREETINGS.length].face);
      pause = () => { resume = faded ? () => void next() : () => rest(hold, fade); };
      later(() => { faded = true; word.classList.add('out'); }, hold);
      later(() => void next(), hold + fade);
    };
    const full = brushInk(ink).end + 60;
    const write = (from: number): void => {
      const t0 = performance.now() - from;
      let t = from;

      pause = () => { resume = () => write(t); };
      pen.draw(from);

      const tick = (now: number): void => {
        if (stale() || !cv.isConnected) return;
        t = now - t0;
        if (t < full) { pen.draw(t); frame = window.requestAnimationFrame(tick); return; }
        pen.draw(Infinity);
        rest(HOLD, FADE);
      };

      frame = window.requestAnimationFrame(tick);
    };
    const begin = still ? (): void => { pen.draw(Infinity); rest(STILL_HOLD, STILL_FADE); } : (): void => write(0);

    if (visible) begin(); else resume = begin;
  };

  return {
    setVisible: (now) => {
      if (stopped || now === visible) return;
      visible = now;
      if (!now) { clear(); pause?.(); pause = null; return; }
      if (!started) { started = true; void next(); return; }

      const go = resume;

      resume = null;
      go?.();
    },
    next: () => void next(),
    stop: () => { stopped = true; clear(); resume = null; pause = null; },
  };
};
