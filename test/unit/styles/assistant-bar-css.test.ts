import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readMainCss } from './helpers/read-main-css';

/*
 * jsdom resolves no var() and loads no stylesheet from an import, so these read
 * the source, like selected-state-neutral.test.ts.
 */
const ASSISTANT_CSS = readFileSync(resolve(__dirname, '../../../src/styles/assistant.css'), 'utf8');
const MAIN_CSS = readMainCss();

/** Every rule whose selector names `attribute`: [selector, body]. */
const rulesFor = (attribute: string): Array<[string, string]> =>
  [...ASSISTANT_CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.includes(attribute))
    .map(([, selector, body]) => [selector.trim(), body]);

/** Every declaration that applies to exactly `selector`, from each rule whose selector list names it. */
const bodyOf = (selector: string): string => rulesFor(selector.match(/data-blok-[\w-]+/)?.[0] ?? selector)
  .filter(([selectors]) => selectors.split(',').map((part) => part.trim()).includes(selector))
  .map(([, body]) => body)
  .join(';');

const PAINT = /(?:^|;)\s*(color|background|background-color)\s*:\s*([^;]+)/g;

const declarations = (token: string): string[] =>
  [...MAIN_CSS.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map((match) => match[1].trim());

const channels = (paint: string): [number, number, number] | null => {
  const named: Record<string, [number, number, number]> = { black: [0, 0, 0], white: [255, 255, 255] };

  if (paint in named) {
    return named[paint];
  }

  const hex = paint.match(/^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/i)?.[1];

  if (hex !== undefined) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;

    return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
  }

  const rgb = paint.match(/^rgba?\((\d+),?\s*(\d+),?\s*(\d+)/);

  return rgb === null ? null : [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
};

/** Every colour a value can paint, in every theme, through var() aliases. */
const paints = (value: string, seen = new Set<string>()): string[] => {
  const alias = value.match(/^var\((--[\w-]+)\)$/)?.[1];

  if (alias === undefined) {
    return [value];
  }
  if (seen.has(alias)) {
    return [];
  }
  seen.add(alias);

  return declarations(alias).flatMap((next) => paints(next, seen));
};

/** Blue family: blue clearly above both red and green. */
const isBlue = (paint: string): boolean => {
  const rgb = channels(paint);

  if (rgb === null) {
    return paint !== 'transparent';
  }

  const [r, g, b] = rgb;

  return b - Math.max(r, g) > 16;
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('Ask AI bar colours', () => {
  it('the colour reader flags blue and passes ink', () => {
    expect(isBlue('#2383e2')).toBe(true);
    expect(isBlue('rgb(76, 159, 255)')).toBe(true);
    expect(isBlue('black')).toBe(false);
    expect(isBlue('#e2e0dc')).toBe(false);
  });

  it.each([
    ['send', 'data-blok-assistant-send'],
    ['keep', 'data-blok-assistant-keep'],
    ['undo', 'data-blok-assistant-undo'],
    ['stop', 'data-blok-assistant-stop'],
    ['action', 'data-blok-assistant-action'],
  ])('%s and its states are not blue in any theme', (_name, attribute) => {
    const rules = rulesFor(attribute);
    const values = rules.flatMap(([, body]) => [...body.matchAll(PAINT)].map((match) => match[2].trim()));

    expect(values.length).toBeGreaterThan(0);
    values.forEach((value) => {
      const resolved = paints(value);

      expect(resolved.length, value).toBeGreaterThan(0);
      resolved.forEach((paint) => expect(isBlue(paint), `${value} → ${paint}`).toBe(false));
    });
  });

  it('send is ink when ready and a gray fill while the field is empty', () => {
    expect(bodyOf('[data-blok-assistant-send]::after')).toMatch(/background:\s*var\(--blok-text\)/);
    expect(bodyOf('[data-blok-assistant-send]:disabled::after')).toMatch(/background:\s*var\(--blok-line-soft\)/);
  });

  it.each(['send', 'stop', 'keep'])('the %s ink is a layer of its own under the glyph', (name) => {
    const button = `[data-blok-assistant-${name}]`;

    expect(bodyOf(button)).toMatch(/isolation:\s*isolate/);
    expect(bodyOf(`${button}::after`)).toMatch(/z-index:\s*-1/);
  });

  it('the send ink sits over its halo, so a press or hover scale never lifts the halo over the ink', () => {
    expect(bodyOf('[data-blok-assistant-send]::before')).toMatch(/z-index:\s*-2/);
  });

  it('only Send has a halo: Keep and Stop have nothing behind their ink', () => {
    expect(bodyOf('[data-blok-assistant-keep]::before')).toBe('');
    expect(bodyOf('[data-blok-assistant-stop]::before')).toBe('');
    expect(bodyOf('[data-blok-assistant-keep]:hover::before')).toBe('');
  });

  it.each([
    ['send', '[data-blok-assistant-send]:hover:not(:disabled)::before'],
  ])('the %s halo shows and turns only on hover', (name, hover) => {
    const rest = bodyOf(`[data-blok-assistant-${name}]::before`);

    expect(rest).toMatch(/background-image:\s*conic-gradient\(/);
    expect(rest).toMatch(/animation:[^;]*infinite/);
    expect(rest).toMatch(/opacity:\s*0\s*(;|$)/);
    expect(rest).toMatch(/animation-play-state:\s*paused/);
    expect(bodyOf(hover)).toMatch(/opacity:\s*(1|0\.\d+)\s*(;|$)/);
    expect(bodyOf(hover)).toMatch(/animation-play-state:\s*running/);
  });

  it.each([
    '[data-blok-assistant-send]:hover:not(:disabled)::before',
  ])('the hover halo %s stays faint and close to the button', (hover) => {
    const body = bodyOf(hover);

    expect(Number(body.match(/opacity:\s*([\d.]+)/)?.[1])).toBeLessThanOrEqual(0.3);
    // No inset on hover: the halo keeps its 3px rest spread and does not grow.
    expect(body).not.toMatch(/inset:/);
  });

  it('Keep and Discard are icon buttons the size of Send: Discard a disc, Keep in Blok\'s own shape', () => {
    ['[data-blok-assistant-undo]', '[data-blok-assistant-keep]'].forEach((button) => {
      expect(bodyOf(button), button).toMatch(/width:\s*var\(--_blok-assistant-dot\)/);
      expect(bodyOf(button), button).toMatch(/height:\s*var\(--_blok-assistant-dot\)/);
      expect(bodyOf(button), button).not.toMatch(/padding-inline/);
    });
    expect(bodyOf('[data-blok-assistant]')).toMatch(/--_blok-assistant-dot:\s*26px/);
    expect(bodyOf('[data-blok-assistant-undo]')).toMatch(/border-radius:\s*50%/);
    expect(bodyOf('[data-blok-assistant-keep]')).toMatch(/border-radius:\s*calc\(var\(--blok-radius-control\) \+ var\(--blok-space-0-5\)\)/);
    expect(bodyOf('[data-blok-assistant-keep]::after')).toMatch(/background:\s*var\(--blok-text\)/);
  });

  it('the two stay level with the first line of the answer', () => {
    ['[data-blok-assistant-head] [data-blok-assistant-undo]', '[data-blok-assistant-head] [data-blok-assistant-keep]'].forEach((button) =>
      expect(bodyOf(button), button).toMatch(/margin-block-start:\s*calc\(\(var\(--_blok-assistant-pill\) - var\(--_blok-assistant-dot\)\) \/ 2\)/));
  });

  it('on hover Keep\'s check shuts and Blok\'s happy eyes open; Keep does not grow', () => {
    expect(bodyOf('[data-blok-assistant-keep] [data-blok-assistant-keep-eyes]')).toMatch(/transform:\s*scaleY\(0\)/);
    expect(bodyOf('[data-blok-assistant-keep]:hover [data-blok-assistant-keep-check]')).toMatch(/transform:\s*scaleY\(0\)/);
    expect(bodyOf('[data-blok-assistant-keep]:hover [data-blok-assistant-keep-eyes]')).toMatch(/transform:\s*scaleY\(1\)/);
    // The eyes wait for the check to shut.
    expect(bodyOf('[data-blok-assistant-keep]:hover [data-blok-assistant-keep-eyes]')).toMatch(/transition-delay:\s*0\.1s/);
    expect(bodyOf('[data-blok-assistant-keep]:hover')).toBe('');
  });

  it('a glyph that is already drawn is never drawn again on hover', () => {
    expect(ASSISTANT_CSS).not.toMatch(/blok-assistant-draw/);
    rulesFor('data-blok-assistant-keep').concat(rulesFor('data-blok-assistant-undo'))
      .forEach(([selector, body]) => expect(body, selector).not.toMatch(/stroke-dash/));
  });

  it('Discard\'s arrow leans back once on hover, on an ease that never passes its target', () => {
    const turn = bodyOf('[data-blok-assistant-undo] svg').match(/cubic-bezier\(([^)]+)\)/)?.[1].split(',').map(Number) ?? [];

    // The hovered button hands the turn to its svg through a variable.
    expect(bodyOf('[data-blok-assistant-undo]:hover')).toMatch(/--_blok-assistant-undo-turn:\s*rotate\(-30deg\)/);
    expect(bodyOf('[data-blok-assistant-undo] svg')).toMatch(/transform:\s*var\(--_blok-assistant-undo-turn,\s*none\)/);
    expect(turn).toHaveLength(4);
    // y1 and y2 inside 0..1: the curve cannot overshoot.
    expect(turn[1]).toBeGreaterThanOrEqual(0);
    expect(turn[1]).toBeLessThanOrEqual(1);
    expect(turn[3]).toBeGreaterThanOrEqual(0);
    expect(turn[3]).toBeLessThanOrEqual(1);
    expect(bodyOf('[data-blok-assistant-undo] svg')).not.toMatch(/ease-bounce/);
  });

  const reducedRule = (selector: string): string => {
    const reduced = [...ASSISTANT_CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)]
      .map((match) => match[1])
      .join('\n');
    const found = [...reduced.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, selectors]) => selectors.split(',').map((part) => part.trim()).includes(selector));

    return found?.[2] ?? '';
  };

  it('under reduced motion buttons do not press in', () => {
    ['[data-blok-assistant-send]:active:not(:disabled)', '[data-blok-assistant-undo]:active', '[data-blok-assistant-keep]:active', '[data-blok-assistant-button]:active']
      .forEach((selector) => expect(reducedRule(selector), selector).toMatch(/transform:\s*none/));
  });

  it('Blok is drawn at 28px and sits on the card\'s top edge, outside the rows', () => {
    const seat = bodyOf('[data-blok-assistant-icon]');
    const mark = bodyOf('[data-blok-assistant-icon] svg');

    expect(mark).toMatch(/width:\s*28px/);
    expect(mark).toMatch(/height:\s*28px/);
    expect(seat).toMatch(/position:\s*absolute/);
    expect(seat).toMatch(/bottom:\s*100%/);
    expect(seat).toMatch(/inset-inline-start:\s*14px/);
    // The card's edge hides what is under it; nothing is cut above or beside him.
    expect(seat).toMatch(/clip-path:\s*inset\(-40px -40px 0 -40px\)/);
  });

  it('at rest he is lowered until only his eyes show over the edge, and he climbs up once', () => {
    const up = bodyOf('[data-blok-assistant-icon] svg');
    const ease = up.match(/transition:\s*translate\s+0\.36s\s+cubic-bezier\(([^)]+)\)/)?.[1].split(',').map(Number) ?? [];

    expect(up).toMatch(/translate:\s*0 1\.2px/);
    expect(bodyOf('[data-blok-assistant-peeking] [data-blok-assistant-icon] svg')).toMatch(/translate:\s*0 9\.4px/);
    expect(ease).toEqual([0.22, 1, 0.36, 1]);
  });

  it('with Blok out of the rows, the field, the answer, the chips and the reply all start on the 12px edge', () => {
    expect(bodyOf('[data-blok-assistant-row]')).toMatch(/padding-inline:\s*var\(--blok-space-3\) var\(--blok-space-2\)/);
    expect(bodyOf('[data-blok-assistant-follow-up] [data-blok-assistant-row]')).not.toMatch(/padding-inline-start/);
    expect(bodyOf('[data-blok-assistant-actions]')).toMatch(/padding-inline:\s*var\(--blok-space-3\) var\(--blok-space-2\)/);
    expect(bodyOf('[data-blok-assistant-reply]')).toMatch(/padding-inline:\s*var\(--blok-space-3\)\s*;/);
  });

  it('the pointer over him is the system grab hand, grabbing while pressed', () => {
    expect(bodyOf('[data-blok-assistant-icon]')).toMatch(/cursor:\s*grab\s*;/);
    expect(bodyOf('[data-blok-assistant-icon]:active')).toMatch(/cursor:\s*grabbing/);
    expect(ASSISTANT_CSS).not.toMatch(/cursor:\s*url\(/);
  });

  it('while he works, only his doodle walks the four Ask AI hues at one steady speed, 4s a lap', () => {
    const walk = ASSISTANT_CSS.match(/@keyframes blok-character-hue\s*\{([\s\S]*?\})\s*\}/)?.[1] ?? '';

    ['think', 'write'].forEach((state) => {
      expect(bodyOf(`[data-blok-assistant-icon] [data-blok-character="${state}"] [data-blok-character-part="doodle"]`), state).toMatch(/animation:\s*blok-character-hue\s+4s\s+linear\s+infinite/);
      // His body and eyes keep their ink.
      expect(bodyOf(`[data-blok-assistant-icon] [data-blok-character="${state}"]`), state).toBe('');
    });
    expect(walk.replace(/\s+/g, ' ').trim()).toBe('0%, 100% { color: var(--blok-pink-text-accent); } 25% { color: var(--blok-orange-icon-soft); } 50% { color: var(--blok-green-icon-soft); } 75% { color: var(--blok-purple-text-accent); }');
  });

  it('his doodle changes colour only while he works, and never for people who asked for less motion', () => {
    expect(ASSISTANT_CSS).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\[data-blok-assistant-icon\] \[data-blok-character="think"\] \[data-blok-character-part="doodle"\]/);
    expect(rulesFor('data-blok-character').filter(([, body]) => /animation:/.test(body)).map(([selector]) => selector.replace(/\s+/g, ' ')))
      .toEqual(['[data-blok-assistant-icon] [data-blok-character="think"] [data-blok-character-part="doodle"], [data-blok-assistant-icon] [data-blok-character="write"] [data-blok-character-part="doodle"]']);
  });

  it('in the dark theme his body is filled and the face he shows gives way to the cut-out one', () => {
    const filled = '[data-blok-character] [data-blok-character-part="body"] rect';
    const face = '[data-blok-character] [data-blok-character-ink]';

    ['[data-blok-theme="dark"] ', ':root:not([data-blok-theme="light"]) '].forEach((theme) => {
      expect(bodyOf(theme + filled), theme).toMatch(/fill:\s*currentColor/);
      expect(bodyOf(theme + face), theme).toMatch(/visibility:\s*hidden/);
    });
    expect(ASSISTANT_CSS).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-blok-theme="light"\]\) \[data-blok-character\]/);
    // Light keeps the outline: no fill outside a dark rule.
    expect(bodyOf(filled)).toBe('');
  });

  it('the focused field shows no box of its own: the bar is its box', () => {
    const fieldCss = readFileSync(resolve(__dirname, '../../../src/styles/field.css'), 'utf8');

    // field.css paints the focus ring with this variable; the bar's field makes it see-through.
    expect(fieldCss).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--_blok-field-ring, var\(--blok-blue-line-focus\)\)/);
    expect(bodyOf('[data-blok-assistant] [data-blok-assistant-field] textarea[data-blok-field]')).toMatch(/--_blok-field-ring:\s*transparent/);
  });

  it('a step line ends in three dots of fixed width, in the line\'s resting ink', () => {
    expect(bodyOf('[data-blok-assistant-dots]')).toMatch(/display:\s*inline-block/);
    expect(bodyOf('[data-blok-assistant-dots]')).toMatch(/white-space:\s*nowrap/);
    expect(bodyOf('[data-blok-assistant-dot]')).toMatch(/display:\s*inline-block/);
    expect(bodyOf('[data-blok-assistant-dot]::before')).toMatch(/content:\s*['"]\.['"]/);
    expect(bodyOf('[data-blok-assistant-dot]::before')).toMatch(/color:\s*var\(--blok-text-faint\)/);
  });

  it('the dots lift in turn: 1.4s a wave, 0.16s apart, a quarter of a letter high, and land once', () => {
    const wave = ASSISTANT_CSS.match(/@keyframes blok-assistant-dot-wave\s*\{([\s\S]*?\})\s*\}/)?.[1] ?? '';

    expect(bodyOf('[data-blok-assistant-dot]')).toMatch(/animation:\s*blok-assistant-dot-wave\s+1\.4s\s+ease-in-out\s+infinite/);
    expect(bodyOf('[data-blok-assistant-dot]:nth-child(3)')).toMatch(/animation-delay:\s*0?\.16s/);
    expect(bodyOf('[data-blok-assistant-dot]:nth-child(4)')).toMatch(/animation-delay:\s*0?\.32s/);
    expect(wave.replace(/\s+/g, ' ').trim()).toBe('0%, 36%, 100% { transform: translateY(0); } 18% { transform: translateY(-0.24em); }');
  });

  it('the dots stand still for people who asked for less motion, in the still line\'s ink', () => {
    expect(ASSISTANT_CSS).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\[data-blok-assistant-dot\]\s*\{\s*animation/);
    expect(reducedRule('[data-blok-assistant-dot]::before')).toMatch(/color:\s*var\(--blok-text-soft\)/);
  });

  it('the "…" itself stays in the line for screen readers, hidden from the eye', () => {
    const hidden = bodyOf('[data-blok-assistant-ellipsis]');

    expect(hidden).toMatch(/position:\s*absolute/);
    expect(hidden).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(hidden).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });

  it('the stylesheet never fades, turns, lights or re-weights Blok: he moves himself', () => {
    rulesFor('data-blok-assistant-icon')
      .forEach(([selector, body]) => expect(body, selector).not.toMatch(/opacity|transform|rotate|stroke-width|filter|blur|drop-shadow|box-shadow/));
    expect(ASSISTANT_CSS).not.toMatch(/data-blok-assistant-light\b|blok-assistant-rose|blok-assistant-bloom|blok-assistant-light\s/);
    expect(bodyOf('[data-blok-assistant-working] [data-blok-assistant-icon]')).toBe('');
  });

  it('under reduced motion the halo and the rise-in stay still, and Blok does not slide', () => {
    expect(reducedRule('[data-blok-assistant-icon] svg')).toMatch(/transition:\s*none/);
    expect(reducedRule('[data-blok-assistant-keep] [data-blok-assistant-keep-eyes]')).toMatch(/transition:\s*none/);
    ['[data-blok-assistant-send]::before', '[data-blok-assistant-action]']
      .forEach((selector) => expect(reducedRule(selector), selector).toMatch(/animation:\s*none/));
  });

  it('a long answer keeps Blok and the buttons at the top, not centred on the text', () => {
    expect(bodyOf('[data-blok-assistant-head]')).toMatch(/align-items:\s*flex-start/);
    expect(bodyOf('[data-blok-assistant-row]')).toMatch(/align-items:\s*center/);
  });

  it('the answer reveals left to right, from soft to sharp, in one pass', () => {
    const summary = bodyOf('[data-blok-assistant-summary]');
    const reveal = ASSISTANT_CSS.match(/@keyframes blok-assistant-reveal\s*\{([\s\S]*?\})\s*\}/)?.[1] ?? '';

    expect(summary).toMatch(/mask-image:\s*linear-gradient\(90deg/);
    expect(summary).toMatch(/animation:\s*blok-assistant-reveal\s[^;]*both/);
    expect(summary).not.toMatch(/infinite/);
    expect(reveal).toMatch(/mask-position/);
    expect(reveal).toMatch(/filter:\s*blur\(/);
  });

  it('under reduced motion the answer lands still', () => {
    expect(reducedRule('[data-blok-assistant-summary]')).toMatch(/animation:\s*none/);
  });

  it('the actions row folds to nothing: its padding is inside its height, and it clips only while it moves', () => {
    expect(bodyOf('[data-blok-assistant-actions]')).toMatch(/box-sizing:\s*border-box/);
    expect(bodyOf('[data-blok-assistant-actions]')).not.toMatch(/overflow/);
    expect(bodyOf('[data-blok-assistant-actions][data-blok-assistant-actions-motion]')).toMatch(/overflow:\s*clip/);
  });

  it('as the row folds, the chips dissolve one after another, and stay still under reduced motion', () => {
    const chip = "[data-blok-assistant-actions-motion='out'] [data-blok-assistant-action]";

    expect(bodyOf(chip)).toMatch(/animation:\s*blok-assistant-dissolve\b/);
    expect(bodyOf(chip)).toMatch(/animation-delay:\s*calc\(var\(--blok-assistant-action-index\)/);
    expect(ASSISTANT_CSS).toMatch(/@keyframes blok-assistant-dissolve\s*\{[\s\S]*?opacity:\s*0/);
    expect(reducedRule(chip)).toMatch(/animation:\s*none/);
  });

  it('Stop is an ink disc with a square in it, and nothing spins round it', () => {
    const glyph = bodyOf('[data-blok-assistant-stop-glyph]');

    expect(bodyOf('[data-blok-assistant-stop]')).toMatch(/border-radius:\s*50%/);
    expect(bodyOf('[data-blok-assistant-stop]::after')).toMatch(/background:\s*var\(--blok-text\)/);
    expect(bodyOf('[data-blok-assistant-stop]::before')).toBe('');
    // The square is a drawing (assistant-bar.ts), 10px a side; the sheet gives it no corner of its own.
    expect(glyph).toMatch(/width:\s*10px/);
    expect(glyph).toMatch(/height:\s*10px/);
    expect(glyph).not.toMatch(/border-radius/);
  });

  it('actions are outlined pills that rise in one after another', () => {
    const [, body] = rulesFor('data-blok-assistant-action').find(([selector]) => selector === '[data-blok-assistant-action]') ?? ['', ''];

    expect(body).toMatch(/border-radius:\s*var\(--blok-radius-pill\)/);
    expect(body).toMatch(/animation-delay:\s*calc\(var\(--blok-assistant-action-index\)/);
  });

  it('the bar opens, chips and icon drawings included, in about half a second', () => {
    const ms = (time: string): number => time.endsWith('ms') ? parseFloat(time) : parseFloat(time) * 1000;
    const iconsCss = readFileSync(resolve(__dirname, '../../../src/styles/ask-ai-icons.css'), 'utf8');
    const barTs = readFileSync(resolve(__dirname, '../../../src/components/modules/assistant/assistant-bar.ts'), 'utf8');
    /** The fourth chip, the last to arrive. */
    const last = 3;
    /** When `animation` plus `calc(index * step + offset)` ends for the last chip. */
    const endOf = (css: string, keyframes: string): number => {
      const match = css.match(new RegExp(`animation:\\s*${keyframes}\\s+([\\d.]+m?s)[^;]*;\\s*animation-delay:\\s*calc\\(var\\(--blok-assistant-action-index\\)\\s*\\*\\s*([\\d.]+m?s)(?:\\s*\\+\\s*([\\d.]+m?s))?\\)`));

      expect(match, keyframes).not.toBeNull();

      const [, duration, step, offset] = match ?? ['', '0ms', '0ms', undefined];

      return ms(duration) + last * ms(step) + (offset === undefined ? 0 : ms(offset));
    };
    const barIn = ASSISTANT_CSS.match(/animation:\s*blok-assistant-in\s+([\d.]+m?s)/)?.[1] ?? '';
    const unfold = Number(barTs.match(/const UNFOLD = \{ duration: (\d+)/)?.[1]);

    const ends = [
      ms(barIn),
      unfold,
      endOf(ASSISTANT_CSS, 'blok-assistant-rise'),
      endOf(iconsCss, 'blok-ask-ai-draw'),
      endOf(iconsCss, 'blok-ask-ai-dot-in'),
    ];

    ends.forEach((end) => {
      expect(end).toBeGreaterThan(0);
      expect(end).toBeLessThanOrEqual(480);
    });
  });

  it('the bar is not docked to the bottom of the window', () => {
    const bar = rulesFor('[data-blok-assistant]').filter(([selector]) => /^\[data-blok-assistant\](?:,|\[|$)/.test(selector));

    expect(bar.length).toBeGreaterThan(0);
    bar.forEach(([, body]) => expect(body).not.toMatch(/(?:^|;|\s)bottom\s*:/));
  });

  it('the prompt field has square corners, so a short textarea does not clip its caret', () => {
    const [, body] = rulesFor('textarea[data-blok-field]').find(([selector]) => selector === '[data-blok-assistant] [data-blok-assistant-field] textarea[data-blok-field]') ?? ['', ''];

    expect(body).toMatch(/border-radius:\s*0\s*;/);
  });
});
