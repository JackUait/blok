import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { I18nInstance } from '../../../../../src/components/utils/tools';
import { createMarkupPanel, DEFAULT_MARKUP_STATE } from '../../../../../src/tools/image/darkroom/markup-panel';
import type { MarkupPanel, MarkupPanelState, MarkupTool } from '../../../../../src/tools/image/darkroom/markup-panel';
import { instrumentArt, TIP_HALF_WIDTHS } from '../../../../../src/tools/image/darkroom/markup-tray-art';

const LABELS: Record<string, string> = {
  'tools.image.markupTools': 'Markup tools',
  'tools.image.markupColors': 'Colors',
  'tools.image.markupSizes': 'Stroke width',
  'tools.image.size': 'Size',
  'tools.image.markupTextStyles': 'Text style',
  'tools.image.markupShapes': 'Shapes',
};

const i18n: I18nInstance = { has: (k) => k in LABELS, t: (k) => LABELS[k] ?? k };

const RED = '#ff3b30';
const YELLOW = '#ffcc00';
const BLUE = '#0a84ff';
const BLACK = '#111111';

type OnChange = (next: MarkupPanelState, changed: keyof MarkupPanelState) => void;

describe('markup panel: the tray', () => {
  let onChange: ReturnType<typeof vi.fn<OnChange>>;
  let panel: MarkupPanel;
  const created: MarkupPanel[] = [];

  const make = (state: Partial<MarkupPanelState> = {}): MarkupPanel => {
    panel = createMarkupPanel({ i18n, state: { ...DEFAULT_MARKUP_STATE, ...state }, onChange, onDelete: vi.fn<() => void>(), onClear: vi.fn<() => void>() });
    created.push(panel);
    document.body.append(panel.reset, panel.el);

    return panel;
  };
  const q = (testid: string): HTMLElement => {
    const el = panel.el.querySelector<HTMLElement>(`[data-blok-testid="${testid}"]`);

    if (el === null) throw new Error(`no ${testid}`);

    return el;
  };
  const one = (selector: string): HTMLElement => {
    const el = panel.el.querySelector<HTMLElement>(selector);

    if (el === null) throw new Error(`no ${selector}`);

    return el;
  };
  const tool = (t: MarkupTool | 'shapes'): HTMLElement => q(`markup-tool-${t}`);
  const swatch = (hex: string): HTMLElement => q(`markup-color-${hex.slice(1)}`);
  const size = (i: number): HTMLElement => q(`markup-size-${i}`);
  const tray = (): HTMLElement => one('[role="radiogroup"][aria-label="Markup tools"]');
  const folded = (el: HTMLElement): boolean => el.closest('.blok-darkroom__markup-fold')?.hasAttribute('data-off') ?? false;
  /** The drawn tip of an instrument: the path the art module marks as the insert. */
  const tip = (t: 'pen' | 'highlighter' | 'eraser'): string => tool(t).querySelector('[data-part="insert"]')?.getAttribute('d') ?? '';
  const tipFor = (t: 'pen' | 'highlighter' | 'eraser', i: 0 | 1 | 2): string => {
    const host = document.createElement('div');

    host.innerHTML = `<svg>${instrumentArt(t, TIP_HALF_WIDTHS[t][i])}</svg>`;

    return host.querySelector('[data-part="insert"]')?.getAttribute('d') ?? '';
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onChange = vi.fn<OnChange>();
  });

  afterEach(() => {
    created.splice(0).forEach((p) => p.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  describe('layout', () => {
    it('lays the icons first, then one hairline, then the three drawing tools', () => {
      make();
      const order = [...tray().querySelectorAll<HTMLElement>('[role="radio"], .blok-darkroom__markup-sep')]
        .map((el) => el.getAttribute('data-tool') ?? '|');

      expect(order).toEqual(['select', 'text', 'shapes', '|', 'pen', 'highlighter', 'eraser']);
    });

    it('draws the pen, the highlighter and the eraser as standing tools, not icons', () => {
      make();

      (['pen', 'highlighter', 'eraser'] as const).forEach((t) => {
        expect(tool(t).classList.contains('blok-darkroom__markup-instrument')).toBe(true);
        expect(tool(t).querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 40 96');
      });
      expect(tool('select').classList.contains('blok-darkroom__markup-instrument')).toBe(false);
    });

    it('keeps colours and widths in two rows, with the text styles, Fill and Delete in the width row', () => {
      make({ tool: 'text' });
      panel.setSelection(['text', 'rect']);
      const rows = [...panel.el.querySelectorAll<HTMLElement>('.blok-darkroom__markup-row')];

      expect(rows).toHaveLength(2);
      expect(rows[0].contains(swatch(RED))).toBe(true);
      [size(0), q('markup-text-style-plain'), q('markup-fill'), q('markup-delete')].forEach((el) => expect(rows[1].contains(el)).toBe(true));
    });
  });

  describe('each tool wears its own ink', () => {
    it('paints the pen red and the highlighter yellow whichever tool is held', () => {
      make({ tool: 'select' });

      expect(tool('pen').style.getPropertyValue('--_blok-markup-tool-ink')).toBe(RED);
      expect(tool('highlighter').style.getPropertyValue('--_blok-markup-tool-ink')).toBe(YELLOW);
    });

    it('repaints only the held tool when a colour is picked', () => {
      make({ tool: 'pen' });
      swatch(BLUE).click();

      expect(tool('pen').style.getPropertyValue('--_blok-markup-tool-ink')).toBe(BLUE);
      expect(tool('highlighter').style.getPropertyValue('--_blok-markup-tool-ink')).toBe(YELLOW);
    });

    it('keeps the pen blue after the user moves to another tool', () => {
      make({ tool: 'pen' });
      swatch(BLUE).click();
      tool('highlighter').click();

      expect(tool('pen').style.getPropertyValue('--_blok-markup-tool-ink')).toBe(BLUE);
    });

    it('flags black ink, so the tip gets a light rim on the dark tray', () => {
      make({ tool: 'pen' });
      swatch(BLACK).click();

      expect(tool('pen').hasAttribute('data-ink-dark')).toBe(true);
      swatch(BLUE).click();
      expect(tool('pen').hasAttribute('data-ink-dark')).toBe(false);
    });
  });

  describe('each tool keeps its own width', () => {
    it('does not thicken the pen when the highlighter is made thick', () => {
      // The user's rule: "width settings of marker and pen must be isolated".
      make({ tool: 'pen', size: 0 });
      tool('highlighter').click();
      size(2).click();
      tool('pen').click();

      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tool: 'pen', size: 0 }), 'tool');
      tool('highlighter').click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tool: 'highlighter', size: 2 }), 'tool');
    });

    it('keeps text and shapes apart from the pen too', () => {
      make({ tool: 'pen', size: 1 });
      tool('text').click();
      size(2).click();
      tool('shapes').click();
      document.querySelector<HTMLElement>('[data-blok-testid="markup-shape-rect"]')?.click();
      size(0).click();
      tool('pen').click();

      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tool: 'pen', size: 1 }), 'tool');
      tool('text').click();
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tool: 'text', size: 2 }), 'tool');
    });

    it('shares one width between all the shapes', () => {
      make({ tool: 'rect', size: 2 });
      panel.pickTool('ellipse');

      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tool: 'ellipse', size: 2 }), 'tool');
    });

    it('draws each tip at its own tool width, not at the held tool width', () => {
      make({ tool: 'pen', size: 0 });
      tool('highlighter').click();
      size(2).click();

      expect(tip('pen')).toBe(tipFor('pen', 0));
      expect(tip('highlighter')).toBe(tipFor('highlighter', 2));
    });

    it('widens the held tip when a width is picked', () => {
      make({ tool: 'pen', size: 0 });
      size(2).click();

      expect(tip('pen')).toBe(tipFor('pen', 2));
    });
  });

  describe('markers that travel', () => {
    it('parks one plate on the held icon and takes it away for a drawing tool', () => {
      make({ tool: 'text' });
      const puck = one('.blok-darkroom__markup-set > .blok-darkroom__markup-puck');

      expect(puck.style.getPropertyValue('--blok-markup-slide-i')).toBe('1');
      expect(puck.hasAttribute('data-off')).toBe(false);
      tool('pen').click();
      expect(puck.hasAttribute('data-off')).toBe(true);
    });

    it('tells the plate which way it travels, so its front edge can lead', () => {
      make({ tool: 'select' });
      const puck = one('.blok-darkroom__markup-set > .blok-darkroom__markup-puck');

      tool('text').click();
      expect(puck.getAttribute('data-dir')).toBe('fwd');
      tool('select').click();
      expect(puck.getAttribute('data-dir')).toBe('back');
    });

    it('lets the plate appear in place, not fly in, after a drawing tool', () => {
      make({ tool: 'pen' });
      const puck = one('.blok-darkroom__markup-set > .blok-darkroom__markup-puck');

      tool('text').click();
      expect(puck.getAttribute('data-dir')).toBe('none');
    });

    it('moves one ring along the colours to the picked one', () => {
      make({ tool: 'pen' });
      const rings = panel.el.querySelectorAll<HTMLElement>('.blok-darkroom__markup-ring');

      expect(rings).toHaveLength(1);
      expect(rings[0].getAttribute('aria-hidden')).toBe('true');
      expect(rings[0].style.getPropertyValue('--blok-markup-slide-i')).toBe('2');
      swatch(BLUE).click();
      expect(rings[0].style.getPropertyValue('--blok-markup-slide-i')).toBe('6');
      expect(rings[0].getAttribute('data-dir')).toBe('fwd');
    });

    it('sends the ring to a tool own colour when that tool is picked up', () => {
      make({ tool: 'pen' });
      tool('highlighter').click();

      expect(one('.blok-darkroom__markup-ring').style.getPropertyValue('--blok-markup-slide-i')).toBe('4');
    });

    it('moves one plate between the three widths', () => {
      make({ tool: 'pen', size: 0 });
      const puck = one('.blok-darkroom__markup-sizes > .blok-darkroom__markup-puck');

      expect(puck.style.getPropertyValue('--blok-markup-slide-i')).toBe('0');
      size(2).click();
      expect(puck.style.getPropertyValue('--blok-markup-slide-i')).toBe('2');
      expect(puck.getAttribute('data-dir')).toBe('fwd');
    });
  });

  describe('rows that fold away', () => {
    it('folds the colours for the eraser and keeps its widths', () => {
      make({ tool: 'eraser' });

      expect(folded(swatch(RED))).toBe(true);
      expect(folded(size(0))).toBe(false);
    });

    it('folds both rows for Select with nothing selected', () => {
      make({ tool: 'select' });

      expect(folded(swatch(RED))).toBe(true);
      expect(folded(size(0))).toBe(true);
    });

    it('opens both rows again for a selected mark', () => {
      make({ tool: 'select' });
      panel.setSelection(['pen']);

      expect(folded(swatch(RED))).toBe(false);
      expect(folded(size(0))).toBe(false);
    });

    it('takes a folded row out of the tab order', () => {
      make({ tool: 'eraser' });
      const fold = swatch(RED).closest<HTMLElement>('.blok-darkroom__markup-fold');

      expect(fold?.hasAttribute('inert')).toBe(true);
      tool('pen').click();
      expect(fold?.hasAttribute('inert')).toBe(false);
    });

    it('keeps the width row open for a spotlight selection, for Delete alone', () => {
      make({ tool: 'select' });
      panel.setSelection(['spotlight']);

      expect(folded(q('markup-delete'))).toBe(false);
      expect(one('.blok-darkroom__markup-label').hidden).toBe(true);
    });
  });

  describe('the width row', () => {
    it('reads Stroke width for the pen and Size for text', () => {
      make({ tool: 'pen' });
      const label = one('.blok-darkroom__markup-label');

      expect(label.textContent).toBe('Stroke width');
      tool('text').click();
      expect(label.textContent).toBe('Size');
    });

    it('reads Size when only text is selected', () => {
      make({ tool: 'select' });
      panel.setSelection(['text']);

      expect(one('.blok-darkroom__markup-label').textContent).toBe('Size');
    });

    it.each([
      ['pen', 'pen'],
      ['highlighter', 'highlighter'],
      ['eraser', 'eraser'],
      ['text', 'text'],
      ['rect', 'pen'],
      ['arrow', 'pen'],
    ] as const)('shows the %s its own marks as the three sizes', (t, kind) => {
      make({ tool: t });

      expect(one('.blok-darkroom__markup-sizes').getAttribute('data-kind')).toBe(kind);
      [0, 1, 2].forEach((i) => expect(size(i).querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 36 28'));
    });

    it('shows a selected highlighter mark its bands, and a selected text its letters', () => {
      make({ tool: 'select' });
      panel.setSelection(['highlighter']);
      expect(one('.blok-darkroom__markup-sizes').getAttribute('data-kind')).toBe('highlighter');
      panel.setSelection(['text']);
      expect(one('.blok-darkroom__markup-sizes').getAttribute('data-kind')).toBe('text');
      panel.setSelection(['text', 'rect']);
      expect(one('.blok-darkroom__markup-sizes').getAttribute('data-kind')).toBe('pen');
    });

    it('draws the eraser sizes in the pen ink, as the ink it will clear', () => {
      make({ tool: 'pen' });
      swatch(BLUE).click();
      tool('eraser').click();

      expect(panel.el.style.getPropertyValue('--_blok-markup-pen-color')).toBe(BLUE);
    });

    it('stands still without motion: no cell wipes', () => {
      make({ tool: 'pen' });
      tool('eraser').click();

      expect(panel.el.querySelector('.blok-darkroom__markup-wipe')).toBeNull();
    });
  });

  describe('with motion allowed', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const delays = (): string[] => [0, 1, 2].map((i) => size(i).querySelector<SVGElement>('.blok-darkroom__markup-wipe')?.style.getPropertyValue('--blok-markup-wipe-delay') ?? '');

    it('wipes the three eraser cells one after another when the eraser is picked up', () => {
      make({ tool: 'pen' });
      tool('eraser').click();

      expect(delays()).toEqual(['0ms', '70ms', '140ms']);
    });

    it('does not wipe on first paint', () => {
      make({ tool: 'eraser' });

      expect(panel.el.querySelector('.blok-darkroom__markup-wipe')).toBeNull();
    });

    it('wipes only the picked cell again when a width is picked', () => {
      make({ tool: 'eraser', size: 0 });
      size(2).click();

      expect(delays()).toEqual(['', '', '0ms']);
    });

    it('eases a tip towards its width over frames, and stops the frames on destroy', () => {
      const frames: FrameRequestCallback[] = [];
      const cancel = vi.fn<(id: number) => void>();

      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
      vi.stubGlobal('cancelAnimationFrame', cancel);
      make({ tool: 'pen', size: 0 });
      size(2).click();

      // Not there yet: the first frame has not run.
      expect(tip('pen')).toBe(tipFor('pen', 0));
      for (let t = 16, i = 0; i < 400 && frames.length > 0; i++, t += 16) frames.splice(0).forEach((cb) => cb(performance.now() + t));
      expect(tip('pen')).toBe(tipFor('pen', 2));

      size(0).click();
      panel.destroy();
      expect(cancel).toHaveBeenCalled();
    });
  });
});
