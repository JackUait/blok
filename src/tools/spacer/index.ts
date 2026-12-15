import { describeSpacer } from '../../shared/tool-descriptions/spacer';
import { spacerSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import { SPACER_LOAD_DEFAULTS } from '../../shared/tool-actions/load-defaults';
import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  SanitizerConfig,
  ToolboxConfig,
} from '../../../types';
import type { SpacerData } from './types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { BlockSettingsClosed } from '../../components/events/BlockSettingsClosed';
import { BlockSettingsOpened } from '../../components/events/BlockSettingsOpened';
import { IconSpacer20 } from '../../components/icons';
import { twMerge } from '../../components/utils/tw';
import { SPACER_WRAPPER_CLASSES } from '../../shared/tool-classes/spacer';
import { AlignmentGuide, collectSiblingBlocks, findSnapTarget, measureEdgeOffsets } from './alignment-guide';
import { renderSpacerPreview } from './preview';
import { COLUMNS_ATTR } from '../columns-shared';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Height bounds and default (px). The minimum matches the default Text block
 * height (16px base font × 1.5 line-height + the blok-block 7px vertical
 * paddings) so a spacer never gets thinner than one line of text; the maximum
 * stops a stray drag from swallowing the page.
 */
const MIN_HEIGHT = 38;
const MAX_HEIGHT = 600;
const DEFAULT_HEIGHT = SPACER_LOAD_DEFAULTS.height;

/**
 * Keyboard resize step for ArrowUp/ArrowDown on a grip (px).
 */
const KEYBOARD_STEP = 8;

type GripEdge = 'top' | 'bottom';

/**
 * Hover discoverability outline; present only while editable
 */
const HOVER_OUTLINE_CLASSES = ['hover:outline-dashed', 'hover:outline-1', 'hover:outline-(--blok-blue-line-accent)'];

/**
 * Non-hover-gated outline used while the chrome is force-shown
 * (fresh insert, active drag)
 */
const PINNED_OUTLINE_CLASSES = ['outline-dashed', 'outline-1', 'outline-(--blok-blue-line-accent)'];

const clampHeight = (value: number): number => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, value));

/**
 * Spacer block tool — an adjustable vertical gap.
 *
 * Stores a single `height` in px. Drag either edge grip (or focus one and
 * press ArrowUp/ArrowDown) to resize. Its main job is lining up content across
 * sibling columns of unequal length, replacing piles of empty paragraphs.
 */
export class SpacerTool implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'spacer';
  }

  public static get describe(): typeof describeSpacer {
    return describeSpacer;
  }

  public static set describe(value: typeof describeSpacer) {
    overrideStatic(this, 'describe', value);
  }

  /**
   * Rendered wrapper element
   */
  private element: HTMLElement | null = null;

  /**
   * Resize grips on the top and bottom edges; absent in read-only mode
   */
  private grips: HTMLElement[] = [];

  /**
   * Decorative px readout shown on hover; absent in read-only mode
   */
  private readout: HTMLElement | null = null;

  /**
   * Current gap height in px
   */
  private height: number;

  /**
   * Whether the tool is currently read-only
   */
  private readOnly: boolean;

  /**
   * Whether this spacer was just created (no stored height yet). A fresh
   * spacer is visually identical to the empty paragraph it replaced, so it
   * reveals its resize chrome until the user interacts elsewhere — otherwise
   * inserting one from the toolbox looks like nothing happened.
   */
  private isFresh: boolean;

  /**
   * Removes the fresh-reveal document listeners; null when no reveal is active
   */
  private dismissFreshReveal: (() => void) | null = null;

  /**
   * Guideline drawn when a dragged edge lines up with a sibling column's block
   */
  private guide = new AlignmentGuide();

  /**
   * Blok API for i18n
   */
  private api: API;

  private block: BlockAPI;

  /**
   * True while this spacer's own block menu holds the chrome open
   */
  private menuReveal = false;

  /**
   * @param options - block tool constructor options
   */
  constructor(options: BlockToolConstructorOptions<SpacerData>) {
    this.api = options.api;
    this.block = options.block;
    this.readOnly = options.readOnly;
    this.isFresh = typeof options.data.height !== 'number';
    this.height = clampHeight(typeof options.data.height === 'number' ? options.data.height : DEFAULT_HEIGHT);
  }

  /**
   * Render the gap: an empty wrapper whose inline height IS the content,
   * plus resize grips on both edges when editable.
   */
  public render(): HTMLElement {
    const wrapper = document.createElement('div');

    wrapper.setAttribute('data-blok-spacer', '');
    wrapper.setAttribute(DATA_ATTR.tool, 'spacer');
    /** `group/spacer` is edit-only: it enables group-hover rules on the grips. */
    wrapper.className = twMerge(SPACER_WRAPPER_CLASSES, 'group/spacer');
    wrapper.style.height = `${this.height}px`;
    this.element = wrapper;

    // In either mode: setReadOnly can make the spacer editable later.
    this.api.events.on(BlockSettingsOpened, this.onBlockMenuOpened);
    this.api.events.on(BlockSettingsClosed, this.onBlockMenuClosed);

    if (!this.readOnly) {
      // The gap is invisible content — the hover outline + px readout are what
      // make it discoverable as a real, resizable block instead of plain
      // margin. In read-only mode the spacer stays fully invisible.
      this.addHoverOutline();
      this.attachGrips();

      if (this.isFresh) {
        this.revealFreshChrome();
      }
    }

    return wrapper;
  }

  public removed(): void {
    this.destroy();
  }

  /** Editor teardown: `editor.destroy()` calls this, never `removed()`. */
  public destroy(): void {
    this.dismissFreshReveal?.();
    this.guide.hide();
    this.api.events.off(BlockSettingsOpened, this.onBlockMenuOpened);
    this.api.events.off(BlockSettingsClosed, this.onBlockMenuClosed);
  }

  /**
   * The menu takes the pointer off the gap, and an invisible block with an open
   * menu reads as a menu for nothing. The event names no block; the menu selects
   * its block before it fires.
   */
  private onBlockMenuOpened = (): void => {
    if (this.readOnly || !this.block.selected) {
      return;
    }

    this.menuReveal = true;
    this.showChrome();
  };

  private onBlockMenuClosed = (): void => {
    if (!this.menuReveal) {
      return;
    }

    this.menuReveal = false;

    const stillPinned = this.element?.hasAttribute('data-blok-spacer-fresh') === true
      || this.element?.hasAttribute('data-blok-spacer-dragging') === true;

    if (!stillPinned) {
      this.hideChrome();
    }
  };

  /**
   * Persist the current height
   */
  public save(): SpacerData {
    return { height: this.height };
  }

  /**
   * Always valid — height is clamped on construction
   */
  public validate(_data: SpacerData): boolean {
    return true;
  }

  /**
   * Toggle read-only in place by adding/removing the resize grips
   */
  public setReadOnly(state: boolean): void {
    this.readOnly = state;

    if (state) {
      this.dismissFreshReveal?.();
      this.element?.classList.remove(...HOVER_OUTLINE_CLASSES);
      this.grips.forEach((grip) => grip.remove());
      this.grips = [];
      this.readout?.remove();
      this.readout = null;
    } else if (this.element !== null && this.grips.length === 0) {
      this.addHoverOutline();
      this.attachGrips();
    }
  }

  /**
   * Toolbox appearance
   */
  /** Nothing: other apps have no gap or outline, and the labels are not content. */
  public static clipboardHtml(): string {
    return '';
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconSpacer20,
      titleKey: 'spacer',
      searchTerms: ['spacer', 'space', 'gap', 'blank', 'whitespace', 'margin', 'padding'],
      searchTermKeys: ['spacer', 'space', 'gap'],
      section: 'advanced',
      preview: { render: renderSpacerPreview, descriptionKey: 'toolbox.preview.spacer' },
    };
  }

  /**
   * Spacer works in read-only mode (renders the gap, hides the grips)
   */
  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * Nothing to sanitize — no HTML content
   */
  public static get sanitize(): SanitizerConfig {
    return spacerSanitize();
  }

  /**
   * Apply a new height to the element and keep the grips' aria values in sync.
   * The inline style mutation is inside the observed block subtree, so the
   * change reaches the Saver/undo pipeline via the regular MutationObserver.
   */
  private setHeight(value: number): void {
    this.height = clampHeight(Math.round(value));

    if (this.element !== null) {
      this.element.style.height = `${this.height}px`;
    }
    this.grips.forEach((grip) => grip.setAttribute('aria-valuenow', String(this.height)));

    if (this.readout !== null) {
      this.readout.textContent = `${this.height}px`;
    }
  }

  /**
   * Work out the height to apply and, when the spacer's moving edge comes close to
   * a sibling column's block, the alignment to mark. `target` is an offset DOWN
   * FROM THE COLUMN LIST'S TOP, not a viewport y — the caller turns it into a line
   * only after the height has landed (see onMove).
   *
   * Two things keep this honest, and both were learned the hard way:
   *
   * Geometry is measured LIVE, in one synchronous batch, and kept as offsets inside
   * the column list. Anything captured at pointerdown goes stale the instant the
   * page scrolls — and a spacer with a block under it makes the page scroll on every
   * single move, because that block becomes the browser's scroll anchor and the
   * browser scrolls to hold it still as the gap grows.
   *
   * The moving edge is always the BOTTOM one, whichever grip is held. A block's top
   * is pinned by flow: resizing can only push the bottom (and the content below it)
   * down. Predicting that the top edge moves put the guideline on a line the spacer
   * could never reach.
   *
   * @param freeHeight - height the raw pointer delta asks for
   * @param blocks - sibling blocks captured at gesture start (structure, not geometry)
   * @param columnList - the enclosing column list; null outside columns
   */
  private resolveSnap(
    freeHeight: number,
    blocks: HTMLElement[],
    columnList: HTMLElement | null
  ): { height: number; target: number | null } {
    if (this.element === null || columnList === null || blocks.length === 0) {
      return { height: freeHeight, target: null };
    }

    const listTop = columnList.getBoundingClientRect().top;
    const spacerTop = this.element.getBoundingClientRect().top - listTop;
    const movingEdge = spacerTop + clampHeight(Math.round(freeHeight));
    const target = findSnapTarget(movingEdge, measureEdgeOffsets(blocks, listTop));

    if (target === null) {
      return { height: freeHeight, target: null };
    }

    const snappedHeight = Math.round(target - spacerTop);

    // Only honour the snap if the aligned height is a legal one; otherwise the
    // guide would promise an alignment the clamp then refuses.
    if (snappedHeight !== clampHeight(snappedHeight)) {
      return { height: freeHeight, target: null };
    }

    return { height: snappedHeight, target };
  }

  /**
   * Draw the guideline across the column list at the given offset, or clear it.
   *
   * Called only once the snapped height is in the layout: applying it can move the
   * page (the block below the spacer is the browser's scroll anchor), so a line
   * placed from a reading taken beforehand would sit a few px off the very block it
   * is meant to be marking.
   *
   * @param target - alignment as an offset down from the column list's top
   * @param columnList - the enclosing column list the guide spans
   */
  private paintGuide(target: number | null, columnList: HTMLElement | null): void {
    if (target === null || columnList === null) {
      this.guide.hide();

      return;
    }

    const listRect = columnList.getBoundingClientRect();

    this.guide.show(listRect.top + target, listRect, columnList);
  }

  /**
   * Make the gap discoverable while editable: dashed accent outline on hover
   */
  private addHoverOutline(): void {
    this.element?.classList.add(...HOVER_OUTLINE_CLASSES);
  }

  /**
   * Show the resize chrome (outline, grips, readout) outright on a freshly
   * inserted spacer, and arm one-shot document listeners that put it back
   * behind the hover gate as soon as the user clicks or types elsewhere.
   */
  private revealFreshChrome(): void {
    if (this.element === null) {
      return;
    }

    this.element.setAttribute('data-blok-spacer-fresh', '');
    this.showChrome();

    const dismiss = (): void => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismiss, true);
      this.dismissFreshReveal = null;
      this.isFresh = false;

      this.element?.removeAttribute('data-blok-spacer-fresh');
      this.hideChrome();
    };

    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismiss, true);
    this.dismissFreshReveal = dismiss;
  }

  /**
   * Force the chrome (outline, grips, readout) visible regardless of hover
   */
  private showChrome(): void {
    this.element?.classList.add(...PINNED_OUTLINE_CLASSES);
    // Drop the hover gate rather than piling `opacity-100` on top of it: both are
    // plain utilities of equal specificity, so which one wins is decided by the
    // order Tailwind happens to emit them in, not by the class list.
    [...this.grips, this.readout].forEach((node) => node?.classList.remove('opacity-0'));
  }

  /**
   * Put the chrome back behind the hover gate
   */
  private hideChrome(): void {
    this.element?.classList.remove(...PINNED_OUTLINE_CLASSES);
    [...this.grips, this.readout].forEach((node) => node?.classList.add('opacity-0'));
  }

  /**
   * Build the edge grips and the hover px readout
   */
  private attachGrips(): void {
    if (this.element === null) {
      return;
    }

    this.attachGrip('top');
    this.attachGrip('bottom');

    // Hover-only px readout. Decorative (aria-hidden) — the grips'
    // aria-valuenow carries the accessible value.
    const readout = document.createElement('span');

    readout.setAttribute('data-blok-spacer-readout', '');
    readout.setAttribute('aria-hidden', 'true');
    readout.textContent = `${this.height}px`;
    readout.className = twMerge(
      'absolute', 'end-2', 'top-1/2', '-translate-y-1/2',
      'text-xs', 'text-text-faint', 'select-none', 'pointer-events-none',
      'opacity-0', 'transition-opacity', 'group-hover/spacer:opacity-100'
    );

    this.element.appendChild(readout);
    this.readout = readout;
  }

  /**
   * Build one edge grip: a keyboard-focusable separator that resizes the gap
   * by pointer drag or arrow keys (mirrors the column resizer a11y). Dragging
   * moves that edge: pulling the bottom edge down or the top edge up grows
   * the gap. On direct hover the pill turns accent-blue and widens so the
   * zone reads as draggable.
   *
   * @param edge - which edge of the spacer the grip controls
   */
  private attachGrip(edge: GripEdge): void {
    if (this.element === null) {
      return;
    }

    // Pointer delta sign: the bottom edge follows the pointer, the top edge
    // moves against it (dragging the top edge up makes the gap taller).
    const direction = edge === 'bottom' ? 1 : -1;

    const grip = document.createElement('div');

    grip.setAttribute('data-blok-spacer-grip', edge);
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'horizontal');
    grip.setAttribute('aria-label', this.api.i18n.t('tools.spacer.resizeAriaLabel'));
    grip.setAttribute('aria-valuemin', String(MIN_HEIGHT));
    grip.setAttribute('aria-valuemax', String(MAX_HEIGHT));
    grip.setAttribute('aria-valuenow', String(this.height));
    grip.setAttribute('tabindex', '0');
    grip.className = twMerge(
      'absolute', 'inset-x-0', 'h-2', 'cursor-ns-resize',
      edge === 'bottom' ? 'bottom-0' : 'top-0',
      'opacity-0', 'transition-opacity',
      'group-hover/spacer:opacity-100', 'focus-visible:opacity-100',
      // The pill: a capsule centered ON the edge line (half in, half out),
      // ringed with the surface color so the dashed outline visibly breaks
      // behind it instead of cutting through it.
      'after:absolute', 'after:left-1/2', 'after:-translate-x-1/2',
      edge === 'bottom' ? 'after:bottom-0 after:translate-y-1/2' : 'after:top-0 after:-translate-y-1/2',
      'after:h-2.5', 'after:w-10', 'after:rounded-full', 'after:bg-(--blok-blue-fill-accent)',
      'after:border-2', 'after:border-solid', 'after:border-fill-page', 'after:shadow-sm',
      'after:transition-all', 'hover:after:w-14'
    );

    grip.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // Arrow keys move the grip's edge: down = edge down, up = edge up.
      const delta = (event.key === 'ArrowDown' ? KEYBOARD_STEP : -KEYBOARD_STEP) * direction;

      this.setHeight(this.height + delta);
    });

    grip.addEventListener('pointerdown', (event: PointerEvent) => {
      event.preventDefault();
      const startY = event.clientY;
      const startHeight = this.height;

      // Pin the chrome for the whole gesture — mid-drag the pointer easily
      // leaves the block, and losing the hover state would make the spacer
      // vanish while the user is resizing it.
      this.element?.setAttribute('data-blok-spacer-dragging', '');
      this.showChrome();

      // Snapshot WHICH blocks to align against, never where they are: the set of
      // sibling blocks cannot change while the grip is held, but their positions
      // can move on any frame (see applySnap). Geometry is measured per move.
      const snapBlocks = this.element === null ? [] : collectSiblingBlocks(this.element);
      const columnList = this.element?.closest<HTMLElement>(`[${COLUMNS_ATTR}]`) ?? null;

      const onMove = (move: PointerEvent): void => {
        const freeHeight = startHeight + (move.clientY - startY) * direction;
        const snap = this.resolveSnap(freeHeight, snapBlocks, columnList);

        this.setHeight(snap.height);
        this.paintGuide(snap.target, columnList);
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);

        this.guide.hide();
        this.element?.removeAttribute('data-blok-spacer-dragging');
        this.hideChrome();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    this.element.appendChild(grip);
    this.grips.push(grip);
  }
}
