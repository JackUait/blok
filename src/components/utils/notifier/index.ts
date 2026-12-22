import { registerLayer } from '../dismissable-layer';
import { syncPortalDirection } from '../portal-direction';
import { prefersReducedMotion } from '../reduced-motion';
import { promoteToTopLayer, removeFromTopLayer } from '../top-layer';

import { dissolve } from './dust';
import { alert, confirm, drawResolved, drawSettled, getWrapper, modalCleanups, prompt, setToastDismisser } from './draw';
import type { NotifierOptions, ConfirmNotifierOptions, PromptNotifierOptions, NotifierPosition } from './types';
import { DEFAULT_NOTIFIER_POSITION } from './types';

const DEFAULT_TIME = 8000;

/**
 * Selector matching any rendered notification inside the toast wrapper.
 */
const NOTIFICATION_SELECTOR = '[data-blok-testid^="notification"]';

/**
 * Per-toast teardown handlers, keyed by the toast element. Lets the
 * replacement path (swap-out) tear down a superseded toast's timer and
 * dismissal layer before it is animated away.
 */
const toastCleanups = new WeakMap<HTMLElement, () => void>();

// Keyed by the caller's options object so `dismiss` closes only the toast that caller showed.
const toastsByOptions = new WeakMap<NotifierOptions, HTMLElement>();
const toastDismiss = new WeakMap<HTMLElement, () => void>();

/**
 * Cards waiting behind the front card, oldest first. Each is drawn only when it
 * reaches the front: a detached element would read as closed to `isClosed`.
 */
const waiting: { options: NotifierOptions; mount: () => void }[] = [];

// Cards dropped from the stack before anyone saw them; `isClosed` reports them closed.
const dropped = new WeakSet<NotifierOptions>();

/** Cards drawn behind the front one. More waiting cards do not add depth. */
const MAX_BEHIND = 2;

// A compact toast is not a card: it replaces the toast on screen as a plain one does.
const isCard = (options: NotifierOptions): boolean =>
  options.type !== 'confirm' && options.type !== 'prompt' && options.actions !== undefined && options.actions.length > 0 && options.compact !== true;

const frontCard = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-blok-testid="notifier-container"] > [data-blok-toast="card"][data-state="open"]');

/** How far each waiting card peeks out; matches --blok-toast-peek in notifier-card.css. */
const PEEK_PX = 8;

/** How much narrower each peek is on each side; matches the peek insets in notifier-card.css. */
const PEEK_INSET_PX = 12;

const px = (value: number): string => `${value}px`;

/** Fewest cards in the deck (front one included) that get a "close all" button. */
const CLEAR_ALL_FROM = 3;

/**
 * Close every card in the deck. Waiting cards go first: closing the front
 * card first would bring the next one up.
 */
const clearAll = (): void => {
  const wrapper = document.querySelector<HTMLElement>('[data-blok-testid="notifier-container"]');

  waiting.splice(0).forEach((entry) => dropped.add(entry.options));
  wrapper?.setAttribute('data-blok-toast-clearing', 'true');
  const card = frontCard();
  const close = card === null ? undefined : toastDismiss.get(card);

  if (close === undefined) {
    syncBehind();
  } else {
    close();
  }
};

/**
 * Keeps the "close all" button in step with the deck. CSS shows it only while
 * the pointer is over the deck or keyboard focus is in it.
 * @param wrapper - the toast wrapper
 */
const syncClearAll = (wrapper: HTMLElement): void => {
  const existing = wrapper.querySelector<HTMLElement>(':scope > [data-blok-toast-clear]');

  if (waiting.length + 1 < CLEAR_ALL_FROM) {
    existing?.remove();
    wrapper.querySelector(':scope > [data-blok-toast-deck-hit]')?.remove();
    wrapper.removeAttribute('data-blok-toast-clearing');

    return;
  }
  // No data-blok-testid on these: `show` takes the first such child for the toast to replace.
  const bar = existing ?? document.createElement('div');

  if (existing === null) {
    const hit = document.createElement('div');
    const count = document.createElement('span');
    const button = document.createElement('button');

    hit.setAttribute('data-blok-toast-deck-hit', '');
    bar.setAttribute('data-blok-toast-clear', '');
    count.setAttribute('data-blok-toast-part', 'clear-count');
    button.type = 'button';
    button.addEventListener('click', clearAll);
    bar.append(count, button);
    wrapper.append(hit, bar);
  }
  const count = bar.querySelector('[data-blok-toast-part="clear-count"]');
  const button = bar.querySelector('button');

  if (count !== null) {
    count.textContent = `+${waiting.length}`;
  }
  if (button !== null) {
    button.textContent = waiting[0]?.options.dismissAllText ?? 'Close all';
  }
};

/**
 * The wrapper draws the waiting cards as edges peeking out behind the front one.
 * The edges follow the front card's box: mid-swap the wrapper also spans the leaving card.
 * Measured a microtask later, once a just-mounted card has its text.
 */
const syncBehind = (wrapper = document.querySelector<HTMLElement>('[data-blok-testid="notifier-container"]')): void => {
  if (wrapper === null) {
    return;
  }
  syncClearAll(wrapper);
  if (waiting.length === 0) {
    wrapper.removeAttribute('data-blok-toast-behind');

    return;
  }
  wrapper.setAttribute('data-blok-toast-behind', String(Math.min(waiting.length, MAX_BEHIND)));
  queueMicrotask(() => {
    const card = frontCard();

    if (card === null || card.parentElement !== wrapper) {
      return;
    }
    // Offsets, not rects: a rising card is translated, and a rect would include that.
    wrapper.style.setProperty('--_blok-toast-peek-left', px(card.offsetLeft));
    wrapper.style.setProperty('--_blok-toast-peek-right', px(wrapper.clientWidth - card.offsetLeft - card.offsetWidth));
    wrapper.style.setProperty('--_blok-toast-peek-top', px(card.offsetTop));
    wrapper.style.setProperty('--_blok-toast-peek-bottom', px(wrapper.clientHeight - card.offsetTop - card.offsetHeight));
  });
};

/**
 * Starts the next card in the leaving card's peek shape, so the stack reads as one
 * deck even when the two cards differ in size. CSS unfolds it from there.
 * @param leaving - the card being closed
 * @param next - the card taking its place
 * @param position - where the stack sits; a top stack peeks downward
 */
const shapeRise = (leaving: HTMLElement, next: HTMLElement, position: NotifierPosition): void => {
  queueMicrotask(() => {
    const shift = position.startsWith('top') ? PEEK_PX : -PEEK_PX;
    const peekLeft = leaving.offsetLeft + PEEK_INSET_PX;
    const peekRight = leaving.offsetLeft + leaving.offsetWidth - PEEK_INSET_PX;

    next.style.setProperty('--_blok-toast-rise-left', px(peekLeft - next.offsetLeft));
    next.style.setProperty('--_blok-toast-rise-right', px(next.offsetLeft + next.offsetWidth - peekRight));
    next.style.setProperty('--_blok-toast-rise-bottom', px(next.offsetHeight - leaving.offsetHeight));
    next.style.setProperty('--_blok-toast-rise-y', px(leaving.offsetTop + shift - next.offsetTop));
  });
};

/** When a launching card reaches its spot; matches the spring's first crossing in blok-toast-launch (notifier-card.css). */
const LAND_MS = 320;

const NUDGE_MS = 460;

// When each card started its launch, so a card queued mid-flight waits for it to land.
const launchedAt = new WeakMap<HTMLElement, number>();

// When each front card's dip ends.
const nudgeEnds = new WeakMap<HTMLElement, number>();

/**
 * The deck forms behind the front card: the edges spring out and the card dips away from them.
 * Both wait while a launching card is still on its way, or the edges would show where it lands.
 * @param position - where the stack sits; a top stack peeks downward, so the card dips up
 */
const nudgeFront = (position: NotifierPosition): void => {
  const card = frontCard();

  if (card === null) {
    return;
  }
  const now = Date.now();
  const wait = Math.max(0, (launchedAt.get(card) ?? 0) + LAND_MS - now);

  // Only the edge that just appeared reads this; a later write would shift the one already out.
  if (waiting.length === 1) {
    card.parentElement?.style.setProperty('--_blok-toast-peek-delay', `${wait}ms`);
  }
  // jsdom and old engines have no Web Animations API. Dips in a burst would add up, so one plays at a time.
  if (prefersReducedMotion() || typeof card.animate !== 'function' || now < (nudgeEnds.get(card) ?? 0)) {
    return;
  }
  nudgeEnds.set(card, now + wait + NUDGE_MS);
  const dip = position.startsWith('top') ? -3 : 3;

  // Added on top of its CSS animations, so an entrance still running is not cut.
  card.animate(
    [
      { transform: 'none' },
      { transform: `translateY(${dip}px) scale(0.985)`, offset: 0.3 },
      { transform: 'none' },
    ],
    { duration: NUDGE_MS, delay: wait, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', composite: 'add' }
  );
};

const dropWaiting = (): void => {
  waiting.splice(0).forEach((entry) => dropped.add(entry.options));
  syncBehind();
};

/**
 * @param options - the object passed to `show`
 * @returns true when that card was still waiting and is now out of the stack
 */
const unqueue = (options: NotifierOptions): boolean => {
  const index = waiting.findIndex((entry) => entry.options === options);

  if (index === -1) {
    return false;
  }
  waiting.splice(index, 1);
  syncBehind();

  return true;
};

/**
 * A pausable auto-dismiss timer. Instead of a fixed `setTimeout` (which keeps
 * counting while the user reads or interacts — a WCAG 2.2.1 failure), it tracks
 * the wall-clock `deadline` and the `remaining` time so it can be paused on
 * hover/focus and resumed on leave/blur (Radix Toast / Sonner behavior).
 */
interface PausableTimer {
  /** Freeze the countdown, banking the remaining time. */
  pause(): void;
  /** Resume counting down from the banked remaining time. */
  resume(): void;
  /** Cancel the timer permanently. */
  clear(): void;
}

/**
 * Creates a {@link PausableTimer}. The timer does not start until `resume()` is
 * called for the first time.
 * @param {number} durationMs - total time before expiry
 * @param {() => void} onExpire - invoked once when the countdown reaches zero
 * @param {boolean} restart - a resume after a pause counts the full time again
 * @returns {PausableTimer}
 */
const createPausableTimer = (durationMs: number, onExpire: () => void, restart = false): PausableTimer => {
  const state = { remaining: durationMs, deadline: 0, handle: null as number | null };

  const resume = (): void => {
    if (state.handle !== null || state.remaining <= 0) {
      return;
    }

    state.deadline = Date.now() + state.remaining;
    state.handle = window.setTimeout(() => {
      state.handle = null;
      state.remaining = 0;
      onExpire();
    }, state.remaining);
  };

  const pause = (): void => {
    if (state.handle === null) {
      return;
    }

    window.clearTimeout(state.handle);
    state.handle = null;
    state.remaining = restart ? durationMs : Math.max(0, state.deadline - Date.now());
  };

  const clear = (): void => {
    if (state.handle !== null) {
      window.clearTimeout(state.handle);
      state.handle = null;
    }
    state.remaining = 0;
  };

  return { pause, resume, clear };
};

/**
 * Returns the slide-in animation class based on position.
 * Top positions slide down, bottom positions slide up.
 */
const getSlideInClass = (position: NotifierPosition): string => {
  return position.startsWith('top') ? 'animate-notify-slide-in-top' : 'animate-notify-slide-in';
};

/**
 * Returns the slide-out animation class based on position.
 */
const getSlideOutClass = (position: NotifierPosition): string => {
  return position.startsWith('top') ? 'animate-notify-slide-out-top' : 'animate-notify-slide-out';
};

/** Slack for the fallback timer, so a running animation's own end usually wins. */
const ANIMATION_END_MARGIN_MS = 50;

/**
 * @param list - a computed time list such as "0.14s, 250ms"
 * @returns each entry in ms; 'auto' and anything unparsable count as 0
 */
const toMs = (list: string): number[] => list.split(',').map((entry) => {
  const value = parseFloat(entry);

  if (Number.isNaN(value)) {
    return 0;
  }

  return entry.trim().endsWith('ms') ? value : value * 1000;
});

/**
 * Longest delay + duration of the element's computed animations, in ms.
 */
const animationLength = (element: HTMLElement): number => {
  const style = window.getComputedStyle(element);

  if (style.animationName === '' || style.animationName === 'none') {
    return 0;
  }
  const durations = toMs(style.animationDuration);
  const delays = toMs(style.animationDelay);

  return Math.max(0, ...durations.map((duration, i) => duration + (delays[i % delays.length] ?? 0)));
};

/**
 * Calls onDone once: on `animationend`, or after the computed animation length when
 * the event never comes (a host sets `animation: none`, the element is hidden, jsdom).
 * @returns cancels the wait without calling onDone
 */
const afterAnimation = (element: HTMLElement, onDone: () => void): (() => void) => {
  const length = animationLength(element);

  if (length === 0) {
    onDone();

    return () => undefined;
  }
  const state = { settled: false, timer: 0 };
  const stop = (): void => {
    state.settled = true;
    window.clearTimeout(state.timer);
    element.removeEventListener('animationend', finish);
  };
  const finish = (): void => {
    if (state.settled) {
      return;
    }
    stop();
    onDone();
  };

  element.addEventListener('animationend', finish, { once: true });
  state.timer = window.setTimeout(finish, length + ANIMATION_END_MARGIN_MS);

  return stop;
};

/**
 * Applies the exit animation, removes the element after it finishes, then calls onDone.
 */
const dismissWithAnimation = (element: HTMLElement, position: NotifierPosition, onDone: () => void): void => {
  element.classList.add(getSlideOutClass(position));

  afterAnimation(element, () => {
    element.remove();
    onDone();
  });
};

// The swap each leaving toast is waiting on, so a newer show replaces the pending toast instead of adding a second one.
const pendingSwaps = new WeakMap<HTMLElement, () => void>();

/**
 * Fades and scales the element out quickly (replacement case), then calls onDone.
 * @returns cancels the swap before onDone runs
 */
const swapOut = (element: HTMLElement, onDone: () => void): (() => void) => {
  element.classList.add('animate-notify-swap-out');

  return afterAnimation(element, () => {
    element.remove();
    onDone();
  });
};

/**
 * Prepare wrapper for notifications.
 * If position changes, removes the old wrapper and creates a fresh one.
 * @param {NotifierPosition} position - desired position
 * @returns {HTMLElement}
 */
const prepare_ = (position: NotifierPosition = DEFAULT_NOTIFIER_POSITION): HTMLElement => {
  const existingWrapper = document.querySelector('[data-blok-testid="notifier-container"]') as HTMLElement;

  if (existingWrapper) {
    // If position has changed, recreate the wrapper at the new location
    if (existingWrapper.getAttribute('data-blok-position') !== position) {
      existingWrapper.remove();
    } else {
      return existingWrapper;
    }
  }

  const wrapper = getWrapper(position);

  document.body.appendChild(wrapper);

  return wrapper;
};

/**
 * Wires the transient toast's full lifecycle (Radix Toast / Sonner parity):
 * a pause-on-hover/focus auto-dismiss timer, a labeled dismiss button,
 * Escape-to-dismiss via the shared dismissal layer, `data-state` animation
 * hooks, and Top-Layer promotion of the wrapper.
 */
const startToastLifecycle = (wrapper: HTMLElement, notify: HTMLElement, position: NotifierPosition, time: number, sticky: boolean): void => {
  notify.setAttribute('data-state', 'open');

  // Promote the toast wrapper into the CSS Top Layer so it renders above host
  // page content. The wrapper keeps its corner positioning via the top-layer
  // CSS reset (see top-layer.ts).
  promoteToTopLayer(wrapper);

  const lifecycle = { disposed: false };

  const dispose = (): void => {
    if (lifecycle.disposed) {
      return;
    }
    lifecycle.disposed = true;
    timer.clear();
    unregisterLayer();
    toastCleanups.delete(notify);
    setToastDismisser(notify, null);
  };

  const dismiss = (): void => {
    const wasConnected = notify.isConnected;

    dispose();

    if (!wasConnected) {
      return;
    }

    notify.setAttribute('data-state', 'closed');

    const next = waiting.shift();

    if (next !== undefined) {
      const hadFocus = notify.contains(document.activeElement);

      next.mount();
      syncBehind();

      const risen = frontCard();

      if (risen !== null) {
        shapeRise(notify, risen, position);
      }
      if (hadFocus) {
        frontCard()?.querySelector<HTMLElement>('[data-blok-testid="notification-dismiss"]')?.focus();
      }
    }
    // Release the Top Layer once the toast is gone and no other notification remains.
    // These run on timers: they use the wrapper in hand, as the global document may be gone by then.
    const release = (): void => {
      syncBehind(wrapper);
      if (wrapper.querySelector(NOTIFICATION_SELECTOR) === null) {
        removeFromTopLayer(wrapper);
      }
    };

    // The wrapper shrinks once the leaving card is out of the layout, so the peeks re-measure.
    if (notify.getAttribute('data-blok-toast') === 'card' && dissolve(notify, release, () => syncBehind(wrapper))) {
      return;
    }
    dismissWithAnimation(notify, position, release);
  };

  // A toast with actions waits for the user. Never pass Infinity instead:
  // setTimeout treats delays above 2^31-1 ms as ~1 ms.
  const timer: PausableTimer = sticky
    ? { pause: () => undefined, resume: () => undefined, clear: () => undefined }
    // research/37 §4.3: Notion's compact toast starts its full time again when the pointer leaves.
    : createPausableTimer(time, dismiss, notify.getAttribute('data-blok-toast') === 'compact');

  const unregisterLayer = registerLayer({
    element: notify,
    onDismiss: dismiss,
    escape: true,
    // Toasts are non-interruptive: an outside click should not dismiss them.
    outside: false,
  });

  // Pause the countdown while the user hovers or keyboard-focus is inside the
  // toast (WCAG 2.2.1). Hover and focus are a union: the timer resumes only
  // when BOTH are gone, so leaving with the pointer while focus is still
  // inside (or vice versa) keeps it paused.
  const interaction = { hovered: false, focused: false };

  const resumeIfIdle = (): void => {
    if (!interaction.hovered && !interaction.focused) {
      timer.resume();
    }
  };

  notify.addEventListener('pointerenter', () => {
    interaction.hovered = true;
    timer.pause();
  });
  notify.addEventListener('pointerleave', () => {
    interaction.hovered = false;
    resumeIfIdle();
  });
  notify.addEventListener('focusin', () => {
    interaction.focused = true;
    timer.pause();
  });
  notify.addEventListener('focusout', () => {
    interaction.focused = false;
    resumeIfIdle();
  });

  toastCleanups.set(notify, dispose);
  setToastDismisser(notify, dismiss);
  toastDismiss.set(notify, dismiss);

  timer.resume();
};

/**
 * Appends the notification to the wrapper and, for transient toasts, starts
 * their auto-dismiss lifecycle.
 */
const appendNotify = (wrapper: HTMLElement, notify: HTMLElement, position: NotifierPosition, time: number, autoDismiss: boolean, sticky: boolean, rise = false): void => {
  wrapper.appendChild(notify);
  if (rise) {
    notify.setAttribute('data-blok-toast-rise', 'true');
  } else {
    notify.classList.add(getSlideInClass(position));
    notify.setAttribute('data-blok-bounce-in', 'true');
    launchedAt.set(notify, Date.now());
  }

  // Modal dialogs (confirm/prompt) stay until the user resolves them.
  if (!autoDismiss) {
    return;
  }

  startToastLifecycle(wrapper, notify, position, time, sticky);
};

/**
 * Show new notification
 * @param {NotifierOptions | ConfirmNotifierOptions | PromptNotifierOptions} options - notification options
 * @param {NotifierPosition} position - notification container position
 * @param directionSource - element whose direction the toast takes
 */
export const show = (
  options: NotifierOptions | ConfirmNotifierOptions | PromptNotifierOptions,
  position: NotifierPosition = DEFAULT_NOTIFIER_POSITION,
  directionSource?: Element | null
): void => {
  if (!options.message) {
    return;
  }

  const wrapper = prepare_(position);
  const time = options.time || DEFAULT_TIME;
  const autoDismiss = options.type !== 'confirm' && options.type !== 'prompt';
  const sticky = options.actions !== undefined && options.actions.length > 0 && options.compact !== true;

  // The wrapper is shared by every editor on the page, so each toast carries its own direction.
  const buildNotify = (): HTMLElement => {
    const notify = buildByType();

    syncPortalDirection(notify, { source: directionSource });

    return notify;
  };

  const buildByType = (): HTMLElement => {
    const type = options.type;

    if (type === 'confirm') {
      return confirm(options as ConfirmNotifierOptions);
    }

    if (type === 'prompt') {
      return prompt(options as PromptNotifierOptions);
    }

    const notify = alert(options);

    toastsByOptions.set(options, notify);

    return notify;
  };

  if (isCard(options) && frontCard() !== null) {
    waiting.push({ options, mount: () => appendNotify(prepare_(position), buildNotify(), position, time, autoDismiss, sticky, true) });
    syncBehind();
    nudgeFront(position);

    return;
  }

  dropWaiting();

  const existing = wrapper.querySelector<HTMLElement>('[data-blok-testid]');

  if (existing) {
    // A swap already under way would mount its own toast too: drop that toast.
    pendingSwaps.get(existing)?.();
    existing.classList.remove('animate-notify-swap-out');

    // Tear down the superseded toast's timer + dismissal layer before it is
    // animated away, so it can't fire after being replaced.
    toastCleanups.get(existing)?.();

    // A superseded confirm/prompt is a modal dialog: close its handle so the
    // page-wide `inert` and its dismissal layer are released.
    modalCleanups.get(existing)?.();

    // Closing a modal handle removes its element synchronously; with nothing
    // left to swap-animate (animationend would never fire), mount immediately.
    if (!existing.isConnected) {
      appendNotify(wrapper, buildNotify(), position, time, autoDismiss, sticky);

      return;
    }

    const cancel = swapOut(existing, () => {
      const notify = buildNotify();

      appendNotify(wrapper, notify, position, time, autoDismiss, sticky);
    });

    // Never shown, so `isClosed` must report it closed.
    pendingSwaps.set(existing, () => {
      cancel();
      dropped.add(options);
    });
  } else {
    const notify = buildNotify();

    appendNotify(wrapper, notify, position, time, autoDismiss, sticky);
  }
};

/**
 * Close the toast shown with exactly this options object, if it is still open.
 * @param options - the object passed to `show`
 */
export const dismiss = (options: NotifierOptions): void => {
  if (unqueue(options)) {
    return;
  }
  const notify = toastsByOptions.get(options);

  if (notify?.isConnected === true) {
    toastDismiss.get(notify)?.();
  }
};

/**
 * @param options - the object passed to `show`
 * @returns true once that toast was drawn and has closed; false while it is still mounting
 */
export const isClosed = (options: NotifierOptions): boolean => {
  if (dropped.has(options)) {
    return true;
  }
  const notify = toastsByOptions.get(options);

  return notify !== undefined && (!notify.isConnected || notify.getAttribute('data-state') !== 'open');
};

/**
 * How long a resolved card stays before it closes itself.
 */
export const RESOLVED_HOLD_MS = 1600;

/**
 * Show the success state on the card shown with these options, then close it.
 * @param options - the object passed to `show`
 * @param message - plain text, e.g. "Image restored"
 */
export const resolve = (options: NotifierOptions, message: string): void => {
  if (unqueue(options)) {
    return;
  }
  const notify = toastsByOptions.get(options);

  if (notify?.isConnected !== true || notify.hasAttribute('data-resolved')) {
    return;
  }
  drawResolved(notify, message);
  window.setTimeout(() => toastDismiss.get(notify)?.(), RESOLVED_HOLD_MS);
};

/**
 * Stop the busy spinner on the card shown with these options, so its actions work again.
 * @param options - the object passed to `show`
 */
export const settle = (options: NotifierOptions): void => {
  const notify = toastsByOptions.get(options);

  if (notify?.isConnected === true) {
    drawSettled(notify);
  }
};

export const Notifier = {
  show,
  dismiss,
  resolve,
  settle,
  isClosed,
};
