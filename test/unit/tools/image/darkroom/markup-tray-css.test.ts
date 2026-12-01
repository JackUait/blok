import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const raw = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/markup-panel.css'), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { selectors: string[]; body: string }

/** Every flat rule in the sheet. At-rule wrappers add no selector of their own. */
const rules = (source: string): Rule[] =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, ' ')),
    body: m[2],
  }));

const ALL = rules(css);

/** Joined declarations of every rule naming exactly that selector. */
const body = (selector: string, source: Rule[] = ALL): string =>
  source.filter((r) => r.selectors.includes(selector)).map((r) => r.body).join(';');

const reduced = rules(css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)')));

const px = (decls: string, prop: string): number => Number(new RegExp(`${prop}:\\s*translateY\\((-?[\\d.]+)px\\)`).exec(decls)?.[1]);
const ms = (decls: string, prop: string): number => Number(new RegExp(`${prop}\\s+(?:var\\(--blok-markup-(lead|trail)\\)|(\\d+)ms)`).exec(decls)?.[2]);

const M = '.blok-darkroom__markup';

describe('markup-panel.css: the tray', () => {
  describe('nothing passes its target', () => {
    it('declares an ease whose control points stay inside 0 and 1', () => {
      const m = /--blok-markup-ease:\s*cubic-bezier\(([^)]+)\)/.exec(css);
      const [, y1, , y2] = (m?.[1] ?? '').split(',').map(Number);

      expect(m).not.toBeNull();
      expect(y1).toBeLessThanOrEqual(1);
      expect(y2).toBeLessThanOrEqual(1);
    });

    it('writes no overshooting curve by hand', () => {
      // The user's words: "miss the target and then hop back to it".
      const curves = [...css.matchAll(/cubic-bezier\(([^)]+)\)/g)].map((m) => m[1].split(',').map(Number));
      const over = curves.filter(([, y1, , y2]) => y1 > 1 || y2 > 1);

      // One is left: the shape picker's own spring, declared once.
      expect(over).toHaveLength(1);
      expect(css).toMatch(/--blok-markup-spring:\s*cubic-bezier/);
    });

    it('keeps that spring to the shape picker', () => {
      const users = ALL.filter((r) => r.body.includes('var(--blok-markup-spring)'));

      expect(users.length).toBeGreaterThan(0);
      // The picker, its tiles, and the spotlight and lens drawn inside two of them.
      users.forEach((r) => r.selectors.forEach((s) => expect(s).toMatch(/markup-(?:shape|spot|lens)/)));
    });
  });

  describe('the tray', () => {
    it('is a well that clips the tools standing in it', () => {
      const tray = body(`${M}-rail`);

      expect(tray).toMatch(/height:\s*var\(--blok-markup-tray\)/);
      expect(tray).toMatch(/overflow:\s*hidden/);
      expect(tray).toMatch(/border-radius:\s*var\(--blok-radius-control-lg\)/);
    });

    it('has a front edge the tools stand behind, which never takes a click', () => {
      const lip = body(`${M}-rail::after`);

      expect(lip).toMatch(/height:\s*var\(--blok-markup-lip\)/);
      expect(lip).toMatch(/bottom:\s*0/);
      expect(lip).toMatch(/pointer-events:\s*none/);
    });

    it('draws that front edge over the tools, so they sit in a pocket', () => {
      // Seen in the editor: the tools were painted over the edge, as if standing in front of the tray.
      const z = (decls: string): number => Number(/z-index:\s*(\d+)/.exec(decls)?.[1] ?? 0);

      expect(z(body(`${M}-rail::after`))).toBeGreaterThan(z(body(`${M}-tool`)));
    });

    it('never scrolls sideways: the cut-off widths were a scrolling row', () => {
      expect(css).not.toMatch(/overflow(?:-x)?:\s*(?:auto|scroll)/);
    });

    it('stands the held tool up, lifts a hovered one a little, and dips a pressed one', () => {
      const art = `${M}-instrument ${M}-art`;
      const rest = px(body(art), 'transform');
      const hover = px(body(`${M}-instrument:hover ${M}-art`), 'transform');
      const held = px(body(`${M}-instrument[aria-checked="true"] ${M}-art`), 'transform');
      const pressed = px(body(`${M}-instrument:active ${M}-art`), 'transform');
      const heldPressed = px(body(`${M}-instrument[aria-checked="true"]:active ${M}-art`), 'transform');

      expect(held).toBeLessThan(hover);
      expect(hover).toBeLessThan(rest);
      expect(pressed).toBeGreaterThan(hover);
      expect(heldPressed).toBeGreaterThan(held);
    });

    it('moves the tools on the ease, never on the spring', () => {
      expect(body(`${M}-instrument ${M}-art`)).toMatch(/transition:\s*transform [^;]*var\(--blok-markup-ease\)/);
    });

    it('draws a standing tool at its own size, not at the 20px icon size', () => {
      const art = body(`${M}-instrument ${M}-art`);

      expect(art).toMatch(/width:\s*40px/);
      expect(art).toMatch(/height:\s*96px/);
    });

    it('gives a standing tool no plate and no shrink on press: it moves instead', () => {
      expect(body(`${M}-instrument:not([aria-checked="true"]):hover`)).toMatch(/background:\s*none/);
      expect(body(`${M}-instrument:active`)).toMatch(/transform:\s*none/);
    });

    it('paints tips in the tool ink and rims dark ink', () => {
      expect(body(`${M}-art-ink`)).toMatch(/fill:\s*var\(--blok-markup-tool-ink\)/);
      expect(body(`${M}-instrument[data-ink-dark] ${M}-art-ink`)).toMatch(/stroke:\s*var\(--blok-markup-rim\)/);
    });
  });

  describe('plates and the colour ring', () => {
    it('place a plate by its slot, from both sides, so the two edges can move apart', () => {
      const puck = body(`${M}-puck`);

      expect(puck).toMatch(/inset-inline-start:\s*calc\(var\(--blok-markup-slide-i\)/);
      expect(puck).toMatch(/inset-inline-end:\s*calc\(/);
    });

    it('lead with the edge facing the move', () => {
      const fwd = body(`${M}-puck[data-dir="fwd"]`);
      const back = body(`${M}-puck[data-dir="back"]`);

      expect(fwd).toMatch(/inset-inline-start var\(--blok-markup-trail\)[^,]*,\s*inset-inline-end var\(--blok-markup-lead\)/);
      expect(back).toMatch(/inset-inline-start var\(--blok-markup-lead\)[^,]*,\s*inset-inline-end var\(--blok-markup-trail\)/);
      expect(css).toMatch(/--blok-markup-lead:\s*240ms/);
      expect(css).toMatch(/--blok-markup-trail:\s*420ms/);
    });

    it('appear in place when they come back from nowhere', () => {
      const none = body(`${M}-puck[data-dir="none"]`);

      expect(none).toMatch(/transition:\s*opacity/);
      expect(none).not.toMatch(/inset/);
      expect(body(`${M}-puck[data-off]`)).toMatch(/opacity:\s*0/);
    });

    it('spread the nine colours across the whole row', () => {
      expect(body(`${M}-swatches`)).toMatch(/justify-content:\s*space-between/);
    });

    it('step the ring by the gap between two colours in a spread row', () => {
      const ring = body(`${M}-ring`);

      expect(ring).toMatch(/--blok-markup-slide-step:\s*calc\(\(100% - var\(--blok-markup-hit\)\) \/ 8\)/);
      expect(ring).toMatch(/border-radius:\s*var\(--blok-radius-pill\)/);
    });

    it('draw the ring in primary ink, never blue', () => {
      const ring = body(`${M}-ring`);

      expect(ring).toMatch(/box-shadow:\s*inset 0 0 0 1\.5px var\(--blok-darkroom-ink\)/);
      expect(ring).not.toMatch(/focus|link|blue|#0a84ff/i);
    });

    it('leave the picked swatch itself without a second ring', () => {
      expect(body(`${M}-swatch[aria-checked="true"]::before`)).not.toMatch(/0 0 0 3/);
    });

    it('do not paint a second plate under the picked width', () => {
      expect(body(`${M}-size[aria-checked="true"]`)).not.toMatch(/background/);
    });
  });

  describe('rows that fold away', () => {
    it('close a row to no height and clip what slides out of it', () => {
      expect(body(`${M}-fold`)).toMatch(/grid-template-rows:\s*1fr/);
      expect(body(`${M}-fold[data-off]`)).toMatch(/grid-template-rows:\s*0fr/);
      expect(body(`${M}-fold-in`)).toMatch(/overflow:\s*hidden/);
      expect(body(`${M}-fold-in`)).toMatch(/min-height:\s*0/);
    });

    it('slide the row up under the tray, then hide it from pointer and screen', () => {
      const shut = body(`${M}-fold[data-off] ${M}-row`);

      expect(shut).toMatch(/transform:\s*translateY\(-115%\)/);
      expect(shut).toMatch(/visibility:\s*hidden/);
      // Hidden only once it has slid away.
      expect(shut).toMatch(/visibility 0s linear 220ms/);
    });

    it('open slower than they close, and the second row trails the first', () => {
      expect(ms(body(`${M}-fold`), 'grid-template-rows')).toBe(440);
      expect(ms(body(`${M}-fold[data-off]`), 'grid-template-rows')).toBe(220);
      expect(body(`${M}-fold + ${M}-fold`)).toMatch(/transition-delay:\s*45ms/);
    });

    it('draw the focus ring inside a control of a folding row, where the clip cannot cut it', () => {
      expect(body(`${M}-fold-in button:focus-visible`)).toMatch(/outline-offset:\s*-2px/);
    });
  });

  describe('the width row', () => {
    it('draws the sizes in the current ink, and the eraser sizes in the pen ink', () => {
      expect(body(`${M}-sizes`)).toMatch(/color:\s*var\(--blok-markup-color\)/);
      expect(body(`${M}-sizes[data-kind="eraser"]`)).toMatch(/color:\s*var\(--blok-markup-pen-color\)/);
    });

    it('draws every size in that ink, picked or not', () => {
      // Seen in the browser: only the picked cell took the ink, the other two stayed white.
      expect(body(`${M}-size`)).toMatch(/color:\s*inherit/);
      expect(body(`${M}-size[aria-checked="true"]`)).toBe('');
    });

    it('makes each size a 36px cell', () => {
      expect(css).toMatch(/--blok-markup-cell:\s*36px/);
      expect(body(`${M}-size`)).toMatch(/width:\s*var\(--blok-markup-cell\)/);
    });

    it('rims a mark only when its ink is too dark to read', () => {
      expect(body(`${M}-cell-rim`)).toMatch(/display:\s*none/);
      expect(body(`${M}[data-ink-dark] ${M}-cell-rim`)).toMatch(/display:\s*inline/);
    });

    it('wipes an eraser band on once, on the ease, after its delay', () => {
      const wipe = body(`${M}-wipe`);

      expect(wipe).toMatch(/stroke-dasharray:\s*1/);
      expect(wipe).toMatch(/animation:\s*blok-markup-wipe [^;]*var\(--blok-markup-ease\)[^;]*var\(--blok-markup-wipe-delay/);
      expect(wipe).toMatch(/both/);
      expect(css).toMatch(/@keyframes blok-markup-wipe\s*\{\s*from\s*\{\s*stroke-dashoffset:\s*1/);
    });

    it('lets a long label give way before the controls do', () => {
      const label = body(`${M}-label`);

      expect(label).toMatch(/min-width:\s*0/);
      expect(label).toMatch(/text-overflow:\s*ellipsis/);
      expect(body(`${M}-cluster`)).toMatch(/flex:\s*none/);
    });
  });

  describe('reduced motion', () => {
    it.each([
      `${M}-instrument ${M}-art`,
      `${M}-puck`,
      `${M}-ring`,
      `${M}-fold`,
      `${M}-row`,
    ])('stills %s', (selector) => {
      expect(body(selector, reduced)).toMatch(/transition:\s*none/);
    });

    it('stills the eraser wipe', () => {
      expect(body(`${M}-wipe`, reduced)).toMatch(/animation:\s*none/);
    });
  });
});
