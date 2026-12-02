import type { ImageMarkup, ImageMarkupTextStyle } from '../../../../types/tools/image';
import {
  IconArrowDiagonal20,
  IconCheck16,
  IconCursor20,
  IconEllipse20,
  IconEmojiStar20,
  IconFill20,
  IconHexagon20,
  IconLineDiagonal20,
  IconMessage20,
  IconRectangle20,
  IconRoundedRectangle20,
  IconSearch20,
  IconSpotlight20,
  IconText20,
  IconTrash20,
} from '../../../components/icons';
import { openModalDialog, type ModalDialogHandle } from '../../../components/utils/modal-dialog';
import { createPositionTracker, positionFixedAnchored } from '../../../components/utils/popover/anchored-position';
import type { I18nInstance } from '../../../components/utils/tools';
import { rovingRadioGroup } from '../../../components/utils/roving-radio-group';
import type { RovingRadioGroup } from '../../../components/utils/roving-radio-group';
import { tr } from '../i18n';
import { contrastInk, MARKUP_COLORS, takesFill } from '../markup/model';
import { instrumentArt, sizeCellArt, stepTip, TIP_HALF_WIDTHS } from './markup-tray-art';
import type { SizeCellKind, TrayTool } from './markup-tray-art';

export type MarkupTool =
  | 'select' | 'pen' | 'highlighter' | 'text' | 'eraser'
  | 'rect' | 'rounded-rect' | 'ellipse' | 'arrow' | 'line' | 'bubble' | 'star' | 'polygon' | 'spotlight' | 'magnifier';
export type MarkupSizeIndex = 0 | 1 | 2;

export interface MarkupPanelState {
  tool: MarkupTool;
  /** One of MARKUP_COLORS. */
  color: string;
  size: MarkupSizeIndex;
  textStyle: ImageMarkupTextStyle;
  fill: boolean;
}

/** What is selected on the stage, so the panel can show context controls. */
/** The kinds of the selected marks, each once; empty when nothing is selected. */
export type MarkupSelectionKind = readonly ImageMarkup['type'][];

export interface MarkupPanelOptions {
  i18n?: I18nInstance;
  state: MarkupPanelState;
  /** The photo, so the framing shape tiles can show it. */
  url?: string;
  /** The user picked something. */
  onChange(next: MarkupPanelState, changed: keyof MarkupPanelState): void;
  /** Delete the selected marks. */
  onDelete(): void;
  /** The "Clear markup" panel reset. */
  onClear(): void;
}

export interface MarkupPanel {
  el: HTMLElement;
  /** Updates every control without callbacks. */
  set(state: MarkupPanelState): void;
  setSelection(kinds: MarkupSelectionKind): void;
  /** Picks a tool as a click on the rail would, colour and size included. */
  pickTool(tool: MarkupTool): void;
  /** One size up or down, as a click on the next size would; a no-op while the sizes are hidden. */
  stepSize(delta: 1 | -1): void;
  /** Picks the shape the Shapes button shows. */
  pickShape(): void;
  /** The Clear markup reset. It reads "Reset"; mount it in the section's heading. */
  reset: HTMLButtonElement;
  /** Shows or hides the Clear markup reset. */
  setHasMarkup(has: boolean): void;
  destroy(): void;
}

const RED = '#ff3b30';

export const DEFAULT_MARKUP_STATE: MarkupPanelState = {
  tool: 'pen',
  color: RED,
  size: 1,
  textStyle: 'outline',
  fill: false,
};

const DEFAULT_COLORS: Partial<Record<MarkupTool, string>> = {
  pen: RED,
  highlighter: '#ffcc00',
  text: '#ffffff',
};

export function defaultColorFor(tool: MarkupTool): string | null {
  return DEFAULT_COLORS[tool] ?? null;
}

interface ToolDef { tool: MarkupTool; key: string; icon: string; letter?: string }

/** Apple's shape grid order, two to a row. */
const SHAPE_DEFS: ToolDef[] = [
  { tool: 'line', key: 'markupLine', icon: IconLineDiagonal20, letter: 'L' },
  { tool: 'arrow', key: 'markupArrow', icon: IconArrowDiagonal20, letter: 'A' },
  { tool: 'rect', key: 'markupRectangle', icon: IconRectangle20, letter: 'R' },
  { tool: 'rounded-rect', key: 'markupRoundedRectangle', icon: IconRoundedRectangle20 },
  { tool: 'ellipse', key: 'markupEllipse', icon: IconEllipse20, letter: 'O' },
  { tool: 'bubble', key: 'markupSpeechBubble', icon: IconMessage20 },
  { tool: 'star', key: 'markupStar', icon: IconEmojiStar20 },
  { tool: 'polygon', key: 'markupPolygon', icon: IconHexagon20 },
  { tool: 'spotlight', key: 'markupSpotlight', icon: IconSpotlight20 },
  { tool: 'magnifier', key: 'markupMagnifier', icon: IconSearch20 },
];

/** These frame the photo instead of drawing on it: no ink to pick, and a hairline above them in the grid. */
const FRAMING_TOOLS: readonly MarkupTool[] = ['spotlight', 'magnifier'];
const isFraming = (t: MarkupTool): boolean => FRAMING_TOOLS.some((f) => f === t);

const isShapeTool = (t: MarkupTool): boolean => SHAPE_DEFS.some((d) => d.tool === t);

/** The rail's one button for every shape; it shows the last shape picked. */
const SHAPES_SLOT = 'shapes';

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab']);

type Slot = ToolDef | typeof SHAPES_SLOT;

interface RackDef extends ToolDef { tool: TrayTool }

/** The tray's icons. The Shapes button stands for every shape. */
const ICONS: Slot[] = [
  { tool: 'select', key: 'markupSelect', icon: IconCursor20, letter: 'V' },
  { tool: 'text', key: 'markupText', icon: IconText20, letter: 'T' },
  SHAPES_SLOT,
];

/** The tray's drawing tools. Each is a standing object, drawn by markup-tray-art.ts, so it has no icon. */
const RACK: RackDef[] = [
  { tool: 'pen', key: 'markupPen', icon: '', letter: 'P' },
  { tool: 'highlighter', key: 'markupHighlighter', icon: '', letter: 'H' },
  { tool: 'eraser', key: 'markupEraser', icon: '', letter: 'E' },
];

/** Visual order. Arrow keys follow it. */
const SLOTS: Slot[] = [...ICONS, ...RACK];

type WidthSlot = 'pen' | 'highlighter' | 'eraser' | 'text' | 'shapes';

/** Where a tool keeps its width. Select and the framing tools draw no line, so they keep none. */
const widthSlot = (t: MarkupTool): WidthSlot | null => {
  if (t === 'pen' || t === 'highlighter' || t === 'eraser' || t === 'text') return t;

  return isShapeTool(t) && !isFraming(t) ? 'shapes' : null;
};

/** Ink too dark to read on the dark tray; it gets a light rim. */
const isDarkInk = (color: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.2;
};

const motionOk = (): boolean => typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The same curve as --blok-markup-ease: it lands once and never passes its target. */
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** The eraser's three cells wipe on this far apart. */
const WIPE_STEP = 70;

/**
 * Moves a plate or the colour ring to slot `i`; -1 takes it away.
 * `data-dir` tells the stylesheet which edge leads, and "none" lets it appear in place.
 * `data-at` is the slot it rests on, kept while it is away; its corner follows that slot.
 */
const slide = (marker: HTMLElement, i: number): void => {
  const prev = Number(marker.getAttribute('data-i') ?? -1);

  marker.toggleAttribute('data-off', i < 0);
  marker.setAttribute('data-i', String(i));
  if (i < 0 || i === prev) return;
  marker.setAttribute('data-at', String(i));
  const dir = i > prev ? 'fwd' : 'back';

  marker.setAttribute('data-dir', prev < 0 ? 'none' : dir);
  marker.style.setProperty('--blok-markup-slide-i', String(i));
};

/** The old word rolls up and out, the new one rolls in from below. */
const roll = (el: HTMLElement, text: string): void => {
  if (el.getAttribute('data-text') === text) return;
  const first = !el.hasAttribute('data-text');

  el.setAttribute('data-text', text);
  if (first || !motionOk() || typeof el.animate !== 'function') {
    el.replaceChildren(text);

    return;
  }
  const out = el.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -7px' }], { duration: 110, easing: 'ease-in' });

  out.onfinish = (): void => {
    // A later roll may have overtaken this one.
    el.replaceChildren(el.getAttribute('data-text') ?? '');
    el.animate([{ opacity: 0, translate: '0 7px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: EASE });
  };
};

/** Parses a drawing built by markup-tray-art.ts into svg nodes. The strings hold no outside input. */
const svgNodes = (inner: string): Node[] => {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml');

  return [...doc.documentElement.childNodes].map((node) => document.importNode(node, true));
};

interface TipAnimator { to(width: number): void; stop(): void }

/** Eases one tool's tip to a width, a frame at a time, redrawing it. Without motion it jumps. */
const tipAnimator = (tool: TrayTool, paint: (inner: string) => void): TipAnimator => {
  const s = { x: Number.NaN, v: 0, target: 0, raf: 0, last: 0 };
  const draw = (): void => paint(instrumentArt(tool, s.x));
  const stop = (): void => {
    if (s.raf !== 0) cancelAnimationFrame(s.raf);
    s.raf = 0;
  };
  const tick = (now: number): void => {
    // A background tab can hand back one very long frame.
    const dt = Math.min(0.032, Math.max(0, now - s.last) / 1000);

    s.last = now;
    Object.assign(s, stepTip(s.x, s.v, s.target, dt));
    const settled = Math.abs(s.target - s.x) < 0.01 && Math.abs(s.v) < 0.05;

    if (settled) Object.assign(s, { x: s.target, v: 0 });
    draw();
    s.raf = settled ? 0 : requestAnimationFrame(tick);
  };

  return {
    to(width: number): void {
      s.target = width;
      if (s.x === width && s.raf === 0) return;
      if (Number.isNaN(s.x) || !motionOk()) {
        stop();
        Object.assign(s, { x: width, v: 0 });
        draw();

        return;
      }
      if (s.raf !== 0) return;
      s.last = performance.now();
      s.raf = requestAnimationFrame(tick);
    },
    stop,
  };
};

const slotHolds = (slot: Slot, tool: MarkupTool): boolean => (slot === SHAPES_SLOT ? isShapeTool(tool) : slot.tool === tool);

/** Same order as MARKUP_COLORS. */
const COLOR_KEYS = [
  'tools.image.markupColorWhite',
  'tools.image.markupColorBlack',
  'tools.colorPicker.color.red',
  'tools.colorPicker.color.orange',
  'tools.colorPicker.color.yellow',
  'tools.colorPicker.color.green',
  'tools.colorPicker.color.blue',
  'tools.colorPicker.color.purple',
  'tools.colorPicker.color.pink',
];

const SIZES: { size: MarkupSizeIndex; key: string }[] = [
  { size: 0, key: 'tools.image.markupSizeThin' },
  { size: 1, key: 'tools.image.markupSizeMedium' },
  { size: 2, key: 'tools.image.markupSizeThick' },
];

const TEXT_STYLE_DEFS: { style: ImageMarkupTextStyle; key: string }[] = [
  { style: 'plain', key: 'tools.image.markupTextPlain' },
  { style: 'outline', key: 'tools.image.markupTextOutline' },
  { style: 'background', key: 'tools.image.markupTextBackground' },
];

/** Tools whose colour the panel remembers per tool. */
const remembers = (t: MarkupTool): boolean => defaultColorFor(t) !== null;

export function createMarkupPanel(o: MarkupPanelOptions): MarkupPanel {
  const t = (key: string): string => tr(o.i18n, key);
  const st: MarkupPanelState = { ...o.state };
  const ui: { selection: MarkupSelectionKind; shape: MarkupTool; cellKind: SizeCellKind | null; cellSize: MarkupSizeIndex } = {
    selection: [], shape: isShapeTool(o.state.tool) ? o.state.tool : 'rect', cellKind: null, cellSize: o.state.size,
  };
  const picked: Partial<Record<MarkupTool, string>> = {};
  // Every tool keeps its own width: a thick highlighter never thickens the pen.
  const inkWidth: MarkupSizeIndex = st.tool === 'eraser' ? 1 : st.size;
  const widths: Record<WidthSlot, MarkupSizeIndex> = {
    pen: inkWidth, highlighter: inkWidth, text: inkWidth, shapes: inkWidth, eraser: st.tool === 'eraser' ? st.size : 1,
  };
  const cleanups: (() => void)[] = [];

  const listen = (node: HTMLElement, fn: () => void): void => {
    node.addEventListener('click', fn);
    cleanups.push(() => node.removeEventListener('click', fn));
  };

  const makeGroup = (className: string, key: string): HTMLDivElement => {
    const radiogroup = document.createElement('div');

    radiogroup.className = className;
    radiogroup.setAttribute('role', 'radiogroup');
    radiogroup.setAttribute('aria-label', t(key));

    return radiogroup;
  };

  const makeRadio = (className: string, testid: string, label: string): HTMLButtonElement => {
    const radio = document.createElement('button');

    radio.type = 'button';
    radio.className = className;
    radio.setAttribute('role', 'radio');
    radio.setAttribute('aria-label', label);
    radio.setAttribute('data-blok-testid', testid);

    return radio;
  };

  const makeSep = (): HTMLSpanElement => {
    const sep = document.createElement('span');

    sep.className = 'blok-darkroom__markup-sep';
    sep.setAttribute('aria-hidden', 'true');

    return sep;
  };

  const root = document.createElement('div');

  root.className = 'blok-darkroom__panel blok-darkroom__markup';

  const makeMarker = (className: string): HTMLSpanElement => {
    const marker = document.createElement('span');

    marker.className = className;
    marker.setAttribute('aria-hidden', 'true');
    // The stylesheet's --blok-markup-slide-i starts at 0.
    marker.setAttribute('data-at', '0');

    return marker;
  };

  const makeBox = (className: string, ...children: HTMLElement[]): HTMLDivElement => {
    const box = document.createElement('div');

    box.className = className;
    box.append(...children);

    return box;
  };

  /* The tray: icons with a sliding plate, a hairline, then the three standing tools. */

  const puck = makeMarker('blok-darkroom__markup-puck');
  const set = makeBox('blok-darkroom__markup-set', puck);
  const rack = makeBox('blok-darkroom__markup-rack');
  const rail = makeGroup('blok-darkroom__markup-rail', 'tools.image.markupTools');

  const describeTool = (btn: HTMLElement, d: ToolDef): void => {
    const label = t(`tools.image.${d.key}`);

    btn.setAttribute('data-tool', d.tool);
    btn.setAttribute('title', d.letter === undefined ? label : `${label} (${d.letter})`);
    if (d.letter !== undefined) btn.setAttribute('aria-keyshortcuts', d.letter);
  };

  const titled = (btn: HTMLElement, d: ToolDef): void => {
    describeTool(btn, d);
    btn.insertAdjacentHTML('beforeend', d.icon);
  };

  const shapeIcon = document.createElement('span');
  const iconBtns = ICONS.map((slot) => {
    if (slot === SHAPES_SLOT) {
      const label = t('tools.image.markupShapes');
      const btn = makeRadio('blok-darkroom__markup-tool blok-darkroom__markup-shapes-btn', 'markup-tool-shapes', label);

      btn.setAttribute('data-tool', SHAPES_SLOT);
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.title = label;
      shapeIcon.className = 'blok-darkroom__markup-shapes-icon';
      btn.append(shapeIcon);
      set.appendChild(btn);

      return btn;
    }
    const btn = makeRadio('blok-darkroom__markup-tool', `markup-tool-${slot.tool}`, t(`tools.image.${slot.key}`));

    titled(btn, slot);
    set.appendChild(btn);

    return btn;
  });
  const instruments = RACK.map((d) => {
    const btn = makeRadio('blok-darkroom__markup-tool blok-darkroom__markup-instrument', `markup-tool-${d.tool}`, t(`tools.image.${d.key}`));

    describeTool(btn, d);
    btn.insertAdjacentHTML('beforeend', '<svg class="blok-darkroom__markup-art" viewBox="0 0 40 96" aria-hidden="true" focusable="false"></svg>');
    rack.appendChild(btn);
    const art = btn.querySelector('svg');

    return { tool: d.tool, btn, tip: tipAnimator(d.tool, (inner) => art?.replaceChildren(...svgNodes(inner))) };
  });
  const toolBtns = [...iconBtns, ...instruments.map((x) => x.btn)];
  const shapesBtn = iconBtns[ICONS.indexOf(SHAPES_SLOT)];

  rail.append(set, makeSep(), rack);

  /* Colours: nine swatches across the row and one ring that travels to the picked one. */

  const ring = makeMarker('blok-darkroom__markup-ring');
  const swatches = makeGroup('blok-darkroom__markup-swatches', 'tools.image.markupColors');

  swatches.appendChild(ring);
  const swatchBtns = MARKUP_COLORS.map((color, i) => {
    const btn = makeRadio('blok-darkroom__markup-swatch', `markup-color-${color.slice(1)}`, t(COLOR_KEYS[i]));

    btn.setAttribute('data-color', color);
    btn.style.setProperty('--blok-markup-swatch', color);
    btn.style.setProperty('--blok-markup-swatch-ink', contrastInk(color));
    btn.innerHTML = IconCheck16;
    swatches.appendChild(btn);

    return btn;
  });

  /* Width: three cells, each the mark that size makes, with a sliding plate. */

  const sizePuck = makeMarker('blok-darkroom__markup-puck');
  const sizeGroup = makeGroup('blok-darkroom__markup-sizes blok-darkroom__markup-ctl', 'tools.image.markupSizes');

  sizeGroup.appendChild(sizePuck);
  const sizeBtns = SIZES.map(({ size, key }) => {
    const btn = makeRadio('blok-darkroom__markup-size', `markup-size-${size}`, t(key));

    btn.setAttribute('data-size', String(size));
    btn.title = t(key);
    sizeGroup.appendChild(btn);

    return btn;
  });

  const styles = makeGroup('blok-darkroom__markup-styles blok-darkroom__markup-ctl', 'tools.image.markupTextStyles');
  const styleBtns = TEXT_STYLE_DEFS.map(({ style, key }) => {
    const btn = makeRadio('blok-darkroom__markup-style', `markup-text-style-${style}`, t(key));
    const preview = document.createElement('span');

    btn.setAttribute('data-style', style);
    preview.className = 'blok-darkroom__markup-aa';
    preview.setAttribute('aria-hidden', 'true');
    preview.textContent = 'Aa';
    btn.appendChild(preview);
    styles.appendChild(btn);

    return btn;
  });

  const makeIconBtn = (className: string, testid: string, key: string, icon: string): HTMLButtonElement => {
    const btn = document.createElement('button');

    btn.type = 'button';
    btn.className = `blok-darkroom__markup-btn ${className} blok-darkroom__markup-ctl`;
    btn.setAttribute('data-blok-testid', testid);
    btn.setAttribute('aria-label', t(key));
    btn.title = t(key);
    btn.innerHTML = icon;

    return btn;
  };

  const fillBtn = makeIconBtn('blok-darkroom__markup-fill', 'markup-fill', 'tools.image.markupFill', IconFill20);
  const deleteBtn = makeIconBtn('blok-darkroom__markup-delete', 'markup-delete', 'blockSettings.delete', IconTrash20);
  const widthSep = makeSep();
  const label = document.createElement('span');

  label.className = 'blok-darkroom__markup-label';
  // The sizes name themselves to assistive tech; this word is for the eye.
  label.setAttribute('aria-hidden', 'true');

  /** A row that slides shut under the tray when the tool has no use for it. */
  const makeFold = (...children: HTMLElement[]): HTMLDivElement =>
    makeBox('blok-darkroom__markup-fold', makeBox('blok-darkroom__markup-fold-in', makeBox('blok-darkroom__markup-row', ...children)));

  const colourFold = makeFold(swatches);
  // The text styles, Fill and Delete join the width row, so the section never grows a third one.
  const widthFold = makeFold(label, makeBox('blok-darkroom__markup-cluster', styles, fillBtn, deleteBtn, widthSep, sizeGroup));

  const reset = document.createElement('button');

  reset.type = 'button';
  reset.className = 'blok-darkroom__btn blok-darkroom__btn--ghost blok-darkroom__section-reset';
  reset.setAttribute('data-action', 'reset-markup');
  reset.setAttribute('data-blok-testid', 'markup-reset');
  reset.setAttribute('data-shown', 'false');
  reset.textContent = t('tools.image.cropReset');
  reset.setAttribute('aria-label', t('tools.image.resetMarkup'));

  root.append(rail, colourFold, widthFold);

  /* State → DOM */

  const slotOf = (tool: MarkupTool): number => SLOTS.findIndex((slot) => slotHolds(slot, tool));
  const checkedTool = (): HTMLElement => toolBtns[slotOf(st.tool)];

  /** A browser drops focus to <body> from a hidden control; hand it to the checked tool. */
  const rescueFocus = (gone: HTMLElement): void => {
    const active = document.activeElement;

    if (active instanceof Node && gone.contains(active)) checkedTool().focus({ preventScroll: true });
  };

  const setShown = (node: HTMLElement, on: boolean): void => {
    node.toggleAttribute('hidden', !on);
    if (!on) rescueFocus(node);
  };

  const check = (btns: HTMLElement[], on: (i: number) => boolean): void => {
    btns.forEach((b, i) => b.setAttribute('aria-checked', String(on(i))));
  };

  /** Shut, a row leaves the tab order too; open, it comes back. */
  const setFold = (fold: HTMLElement, open: boolean): void => {
    fold.toggleAttribute('data-off', !open);
    fold.toggleAttribute('inert', !open);
    if (!open) rescueFocus(fold);
  };

  /** A drawing tool shows the ink it will draw with, held or not. */
  const inkOf = (tool: MarkupTool): string => (st.tool === tool ? st.color : picked[tool] ?? defaultColorFor(tool) ?? st.color);
  const widthOf = (tool: TrayTool): MarkupSizeIndex => (st.tool === tool ? st.size : widths[tool]);

  /** What the three sizes draw: the marks of the selection, or of the tool in hand. */
  const cellKind = (): SizeCellKind => {
    const sel = ui.selection;

    if (sel.length > 0 && sel.every((k) => k === 'text')) return 'text';
    if (sel.length > 0) return sel.every((k) => k === 'highlighter') ? 'highlighter' : 'pen';

    return st.tool === 'text' || st.tool === 'highlighter' || st.tool === 'eraser' ? st.tool : 'pen';
  };

  /** Picking up the eraser wipes its three cells one after another; picking a size wipes that cell again. */
  const paintCells = (kind: SizeCellKind): void => {
    const wipes = kind === 'eraser' && ui.cellKind !== null && motionOk();

    if (kind !== ui.cellKind) {
      sizeBtns.forEach((b, i) => b.replaceChildren(...svgNodes(sizeCellArt(kind, SIZES[i].size, wipes ? i * WIPE_STEP : undefined))));
      sizeGroup.setAttribute('data-kind', kind);
    } else if (wipes && st.size !== ui.cellSize) {
      sizeBtns[st.size].replaceChildren(...svgNodes(sizeCellArt(kind, st.size, 0)));
    }
    ui.cellKind = kind;
    ui.cellSize = st.size;
  };

  const render = (): void => {
    const toolIndex = slotOf(st.tool);
    const sel = ui.selection;
    const kind = cellKind();

    check(toolBtns, (i) => i === toolIndex);
    if (isShapeTool(st.tool)) ui.shape = st.tool;
    if (shapesBtn.getAttribute('data-shape') !== ui.shape) {
      shapesBtn.setAttribute('data-shape', ui.shape);
      shapeIcon.innerHTML = SHAPE_DEFS.find((d) => d.tool === ui.shape)?.icon ?? '';
    }
    picker.items.forEach((b, i) => b.setAttribute('aria-checked', String(SHAPE_DEFS[i]?.tool === st.tool)));
    paintPicker();
    slide(puck, ICONS.findIndex((slot) => slotHolds(slot, st.tool)));
    slide(ring, MARKUP_COLORS.indexOf(st.color));
    slide(sizePuck, st.size);
    check(swatchBtns, (i) => MARKUP_COLORS[i] === st.color);
    check(sizeBtns, (i) => SIZES[i].size === st.size);
    check(styleBtns, (i) => TEXT_STYLE_DEFS[i].style === st.textStyle);
    fillBtn.setAttribute('aria-pressed', String(st.fill));
    root.style.setProperty('--blok-markup-color', st.color);
    root.style.setProperty('--blok-markup-ink', contrastInk(st.color));
    // The eraser's sizes are drawn in the pen's ink: the ink it will clear.
    root.style.setProperty('--blok-markup-pen-color', inkOf('pen'));
    root.toggleAttribute('data-ink-dark', isDarkInk(kind === 'eraser' ? inkOf('pen') : st.color));
    instruments.forEach(({ tool, btn, tip }) => {
      if (tool !== 'eraser') {
        btn.style.setProperty('--blok-markup-tool-ink', inkOf(tool));
        btn.toggleAttribute('data-ink-dark', isDarkInk(inkOf(tool)));
      }
      btn.setAttribute('data-size', String(widthOf(tool)));
      tip.to(TIP_HALF_WIDTHS[tool][widthOf(tool)]);
    });

    const any = sel.length > 0;
    const showColors = any ? sel.some((k) => !isFraming(k)) : st.tool !== 'eraser' && st.tool !== 'select' && !isFraming(st.tool);
    const showSizes = showColors || st.tool === 'eraser';
    const showStyles = st.tool === 'text' || sel.includes('text');
    const showFill = any ? sel.some((k) => takesFill(k)) : takesFill(st.tool);
    const showDelete = any;
    const extras = showStyles || showFill || showDelete;

    root.setAttribute('data-tool', st.tool);
    paintCells(kind);
    roll(label, t(kind === 'text' ? 'tools.image.size' : 'tools.image.markupSizes'));
    setShown(sizeGroup, showSizes);
    setShown(label, showSizes);
    setShown(widthSep, showSizes && extras);
    setShown(styles, showStyles);
    setShown(fillBtn, showFill);
    setShown(deleteBtn, showDelete);
    setFold(colourFold, showColors);
    setFold(widthFold, showSizes || extras);
    rovings.forEach((r) => r.refresh());
  };

  const picker: { handle: ModalDialogHandle | null; el: HTMLElement | null; items: HTMLElement[]; roving: RovingRadioGroup | null } = {
    handle: null, el: null, items: [], roving: null,
  };

  /** The tiles draw in the ink the user will draw with. */
  const paintPicker = (): void => {
    const el = picker.el;

    if (el === null) return;
    el.style.setProperty('--blok-markup-color', st.color);
    el.setAttribute('data-size', String(st.size));
    el.toggleAttribute('data-fill', st.fill);
    // Ink that takes a light contrast ink is too dark to read on the dark glass.
    el.toggleAttribute('data-ink-dark', contrastInk(st.color) !== contrastInk('#ffffff'));
  };

  const photoTile = (btn: HTMLElement, tool: MarkupTool, url: string): void => {
    const photo = (): HTMLImageElement => {
      const img = document.createElement('img');

      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.src = url;

      return img;
    };
    const mark = document.createElement('span');

    mark.className = tool === 'magnifier' ? 'blok-darkroom__markup-lens' : 'blok-darkroom__markup-spot';
    mark.setAttribute('aria-hidden', 'true');
    if (tool === 'magnifier') mark.appendChild(photo());
    btn.setAttribute('data-photo', '');
    btn.append(photo(), mark);
  };

  const closePicker = (): void => picker.handle?.close();

  const openPicker = (): void => {
    if (picker.handle) return;
    const content = document.createElement('div');
    const grid = makeGroup('blok-darkroom__markup-shape-grid', 'tools.image.markupShapes');

    content.className = 'blok-darkroom__markup-shapes';
    content.setAttribute('data-blok-testid', 'markup-shapes');
    // The focus ring waits for a navigation key: opening the picker is not navigating.
    content.addEventListener('keydown', (e) => {
      if (NAV_KEYS.has(e.key)) content.setAttribute('data-blok-keyboard-navigated', '');
    });
    picker.el = content;
    picker.items = SHAPE_DEFS.map((d, i) => {
      const btn = makeRadio('blok-darkroom__markup-shape', `markup-shape-${d.tool}`, t(`tools.image.${d.key}`));
      const url = isFraming(d.tool) ? o.url : undefined;

      titled(btn, url === undefined ? d : { ...d, icon: '' });
      if (url !== undefined) photoTile(btn, d.tool, url);
      // pathLength 1 lets one dash length trace every glyph, whatever its real length.
      btn.querySelectorAll('svg > *').forEach((m) => m.setAttribute('pathLength', '1'));
      btn.style.setProperty('--blok-markup-shape-i', String(i));
      // Framing tiles have no ink to pick.
      if (!isFraming(d.tool)) btn.setAttribute('data-ink', '');
      if (takesFill(d.tool)) btn.setAttribute('data-fillable', '');
      btn.setAttribute('aria-checked', String(d.tool === st.tool));
      btn.addEventListener('click', () => {
        pickTool(d.tool);
        closePicker();
      });
      if (d.tool === FRAMING_TOOLS[0]) grid.appendChild(makeSep());
      grid.appendChild(btn);

      return btn;
    });
    content.appendChild(grid);
    paintPicker();
    picker.roving = rovingRadioGroup({
      radios: picker.items,
      orientation: 'both',
      getSelectedIndex: () => SHAPE_DEFS.findIndex((d) => d.tool === st.tool),
      onSelect: (i) => pickTool(SHAPE_DEFS[i].tool),
    });
    const reposition = (): void => {
      positionFixedAnchored(content, shapesBtn, { side: 'top', align: 'center', offset: 8 });
    };
    const tracker = createPositionTracker(content, reposition);

    picker.handle = openModalDialog({
      content,
      // Inside the panel, so it inherits the dark-glass tokens; the top layer still lifts it.
      container: root,
      label: t('tools.image.markupShapes'),
      anchor: shapesBtn,
      initialFocus: () => picker.items[Math.max(0, SHAPE_DEFS.findIndex((d) => d.tool === ui.shape))] ?? null,
      onDismiss: closePicker,
      onClose: () => {
        tracker.detach();
        picker.roving?.destroy();
        picker.roving = null;
        picker.items = [];
        picker.el = null;
        picker.handle = null;
        shapesBtn.setAttribute('aria-expanded', 'false');
        // A click does not focus a button in Safari, so focus restore alone could land on body.
        if (shapesBtn.isConnected) shapesBtn.focus({ preventScroll: true });
      },
    });
    shapesBtn.setAttribute('aria-expanded', 'true');
    reposition();
    tracker.attach();
  };

  const emit = (changed: keyof MarkupPanelState): void => {
    render();
    o.onChange({ ...st }, changed);
  };

  const pickTool = (tool: MarkupTool): void => {
    if (tool === st.tool) return;
    const from = widthSlot(st.tool);
    const to = widthSlot(tool);

    if (from !== null) widths[from] = st.size;
    st.tool = tool;
    if (to !== null) st.size = widths[to];
    const color = picked[tool] ?? defaultColorFor(tool);

    if (color !== null) st.color = color;
    emit('tool');
  };

  const pickColor = (color: string): void => {
    if (color === st.color) return;
    st.color = color;
    if (remembers(st.tool)) picked[st.tool] = color;
    emit('color');
  };

  const pickSlot = (i: number): void => {
    const slot = SLOTS[i];

    if (slot !== undefined) pickTool(slot === SHAPES_SLOT ? ui.shape : slot.tool);
  };

  const pickSize = (size: MarkupSizeIndex): void => {
    if (size === st.size) return;
    st.size = size;
    emit('size');
  };

  const pickStyle = (style: ImageMarkupTextStyle): void => {
    if (style === st.textStyle) return;
    st.textStyle = style;
    emit('textStyle');
  };

  const rovings: RovingRadioGroup[] = [
    rovingRadioGroup({
      radios: toolBtns,
      getSelectedIndex: () => slotOf(st.tool),
      onSelect: (i) => pickSlot(i),
    }),
    rovingRadioGroup({
      radios: swatchBtns,
      getSelectedIndex: () => MARKUP_COLORS.indexOf(st.color),
      onSelect: (i) => pickColor(MARKUP_COLORS[i]),
    }),
    rovingRadioGroup({
      radios: sizeBtns,
      getSelectedIndex: () => SIZES.findIndex((s) => s.size === st.size),
      onSelect: (i) => pickSize(SIZES[i].size),
    }),
    rovingRadioGroup({
      radios: styleBtns,
      getSelectedIndex: () => TEXT_STYLE_DEFS.findIndex((s) => s.style === st.textStyle),
      onSelect: (i) => pickStyle(TEXT_STYLE_DEFS[i].style),
    }),
  ];

  toolBtns.forEach((b, i) => listen(b, () => (b === shapesBtn ? openPicker() : pickSlot(i))));
  swatchBtns.forEach((b, i) => listen(b, () => pickColor(MARKUP_COLORS[i])));
  sizeBtns.forEach((b, i) => listen(b, () => pickSize(SIZES[i].size)));
  styleBtns.forEach((b, i) => listen(b, () => pickStyle(TEXT_STYLE_DEFS[i].style)));
  listen(fillBtn, () => {
    st.fill = !st.fill;
    emit('fill');
  });
  listen(deleteBtn, () => o.onDelete());
  listen(reset, () => o.onClear());

  render();

  return {
    el: root,
    set(state: MarkupPanelState): void {
      Object.assign(st, state);
      render();
    },
    setSelection(kinds: MarkupSelectionKind): void {
      ui.selection = kinds;
      render();
    },
    pickTool,
    stepSize(delta: 1 | -1): void {
      const next = SIZES[SIZES.findIndex((s) => s.size === st.size) + delta];

      if (next !== undefined && !sizeGroup.hidden) pickSize(next.size);
    },
    pickShape(): void {
      pickTool(ui.shape);
    },
    reset,
    setHasMarkup(has: boolean): void {
      // An attribute, not [hidden]: the reset keeps its box so the panel never jumps.
      reset.setAttribute('data-shown', String(has));
      if (!has) rescueFocus(reset);
    },
    destroy(): void {
      closePicker();
      instruments.forEach((x) => x.tip.stop());
      rovings.forEach((r) => r.destroy());
      cleanups.splice(0).forEach((fn) => fn());
    },
  };
}
