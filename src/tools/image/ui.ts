import type { ImageCrop, ImageData, ImageSize } from '../../../types/tools/image';
import type { MediaVariant } from '../../../types/configs/media';
import { readVariants } from '../../shared/read-variants';
import { DATA_ATTR } from '../../components/constants/data-attributes';
/**
 * Mirror of the upstream ImageAlign* union from types/tools/image.d.ts,
 * kept local so the i18n regression scan finds no stray hardcoded copy.
 */
type ImageAlign = 'left' | 'center' | 'right';
import { onHover as tooltipOnHover, hide as tooltipHide, show as tooltipShow } from '../../components/utils/tooltip';
import type { I18nInstance } from '../../components/utils/tools';
import {
  IconCaption16,
  IconChevronLeft16,
  IconChevronRight16,
  IconCollapseFullscreen16,
  IconSliders16,
  IconDownload16,
  IconExpandFullscreen16,
  IconAlignCenter16,
  IconAlignLeft16,
  IconAlignRight16,
  IconLink16,
  IconDotsHorizontal16,
  IconReplace16,
  IconPlus16,
  IconMinus16,
} from '../../components/icons';
import { readAdjust, type FilterSet } from './adjust';
import { showFullWidth } from './full-width';
import { isIdentity, orientedSize, readGeometry } from './geometry';
import { applyImageFilter, buildFrame, naturalOf, pickEdits, type ImageEdits } from './image-view';
import { readMarkup } from './markup/model';
import { downloadImage } from './download';
import { tr } from './i18n';
import { pageTheme } from '../code/page-theme';
import { promoteToTopLayer, removeFromTopLayer } from '../../components/utils/top-layer';
import { registerLayer } from '../../components/utils/dismissable-layer';
import { inlineDelta, logicalArrow, type TextDirection } from '../../components/utils/direction';
import { syncPortalDirection } from '../../components/utils/portal-direction';
import { lastPointerPress } from '../../components/utils/last-pointer-press';
import { openLayer } from '../../components/utils/open-layers';

const ALIGN_TO_TEXT_ALIGN: Record<ImageAlign, string> = {
  left: 'left',
  center: 'center',
  right: 'right',
};

const ALIGN_ICON: Record<ImageAlign, string> = {
  left: IconAlignLeft16,
  center: IconAlignCenter16,
  right: IconAlignRight16,
};

function bindIntrinsicAspect(img: HTMLImageElement, wrapper: HTMLElement, w: number, h: number): void {
  const target = wrapper;
  const apply = (): void => {
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (nw > 0 && nh > 0) {
      target.style.aspectRatio = `${w * nw} / ${h * nh}`;
    }
  };
  if (img.complete) apply();
  else img.addEventListener('load', apply, { once: true });
}

function alignLabel(i18n: I18nInstance | undefined, value: ImageAlign): string {
  switch (value) {
    case 'left': return tr(i18n, 'tools.image.alignmentLeftAria');
    case 'center': return tr(i18n, 'tools.image.alignmentCenterAria');
    case 'right': return tr(i18n, 'tools.image.alignmentRightAria');
  }
}

function wrapInPicture(img: HTMLImageElement, variants: MediaVariant[]): HTMLElement {
  const picture = document.createElement('picture');

  // No box of its own, so crop and sizing styles on the img still apply.
  picture.style.display = 'contents';
  for (const variant of variants) {
    const source = document.createElement('source');

    source.setAttribute('type', variant.mimeType);
    source.setAttribute('srcset', variant.url);
    picture.appendChild(source);
  }
  picture.appendChild(img);

  return picture;
}

export function renderImage(
  data: Partial<ImageData> & { url: string },
  filters?: FilterSet
): HTMLElement {
  const figure = document.createElement('figure');
  figure.className = 'blok-image-inner';
  figure.setAttribute('data-role', 'image-figure');
  figure.style.margin = '0';
  // With no side saved, the figure takes the side its root gets from CSS.
  if (data.alignment !== undefined) figure.style.textAlign = ALIGN_TO_TEXT_ALIGN[data.alignment];
  figure.style.position = 'relative';
  if (data.fullWidth === true) {
    showFullWidth(figure, true, data.fullWidthHeight);
  } else if (data.width !== undefined) {
    figure.style.width = `${data.width}%`;
  }

  const img = document.createElement('img');
  img.setAttribute(DATA_ATTR.blockContextMenu, '');
  img.setAttribute('loading', 'lazy');
  img.setAttribute('src', data.url);
  img.setAttribute('alt', data.alt ?? '');
  img.draggable = false;

  // `url` stays on the <img>, so everything that queries `img` keeps working.
  const better = (readVariants(data.variants, data.url) ?? []).filter((variant) => variant.url !== data.url);
  const content: HTMLElement = better.length === 0 ? img : wrapInPicture(img, better);
  const geometry = readGeometry(data);
  const { filter, strength, adjust } = readAdjust(data);

  const markup = readMarkup(data.markup);

  applyImageFilter(img, filter, adjust, strength, filters);

  if (!isIdentity(geometry) || markup.length > 0) {
    const frame = buildFrame(img, { natural: naturalOf(data), geometry, crop: data.crop, content, markup });

    frame.style.width = '100%';
    figure.appendChild(frame);
  } else if (data.crop) {
    const { x, y, w, h, shape } = data.crop;
    const wrapper = document.createElement('div');
    wrapper.className = 'blok-image-crop';
    wrapper.setAttribute('data-role', 'image-crop');
    wrapper.style.overflow = 'hidden';
    wrapper.style.position = 'relative';
    // Fallback until natural dims resolve — matches crop-region aspect only for square sources.
    wrapper.style.aspectRatio = `${w} / ${h}`;
    wrapper.style.width = '100%';
    if (shape) wrapper.setAttribute('data-shape', shape);
    img.style.display = 'block';
    // Opt out of the editor's global `img { max-width: 100% }` preflight so
    // the (100/w)*100% width below can actually scale the source past the wrapper.
    img.style.maxWidth = 'none';
    img.style.width = `${(100 / w) * 100}%`;
    // Height is intentionally unset so the img keeps its natural aspect inside the wrapper.
    // transform % resolves against the element's own box, so -x%/-y% shift the
    // img by x% of its width and y% of its height. margin-top % would instead
    // resolve against the container's WIDTH, skewing vertically for non-square crops.
    img.style.transform = `translate(-${x}%, -${y}%)`;
    // Crop is in percent of intrinsic pixels; the cropped region's pixel aspect is
    // (w*NW)/(h*NH), not w/h. Refine the wrapper's aspect once intrinsic dims are
    // known so non-square sources aren't squashed into a crop-aspect box.
    bindIntrinsicAspect(img, wrapper, w, h);
    wrapper.appendChild(content);
    figure.appendChild(wrapper);
  } else {
    figure.appendChild(content);
  }

  return figure;
}

export interface CaptionOptions {
  value: string;
  placeholder: string;
  readOnly: boolean;
}

export function renderCaption(opts: CaptionOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'blok-image-caption';
  el.setAttribute('contenteditable', opts.readOnly ? 'false' : 'true');
  el.setAttribute('data-placeholder', opts.placeholder);
  // The textbox contract is only declared while the field is editable: in
  // read-only the caption is static text, and `aria-multiline` is invalid
  // without the role. `data-placeholder` is not an accessible name, so the
  // (already localized) placeholder copy doubles as the aria-label.
  if (!opts.readOnly) {
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-multiline', 'true');
    el.setAttribute('aria-label', opts.placeholder);
    el.setAttribute(DATA_ATTR.draftField, '');
  }
  el.textContent = opts.value;
  el.style.outline = 'none';
  el.style.textAlign = 'start';
  return el;
}

export interface CaptionRowOptions {
  caption: CaptionOptions;
  i18n?: I18nInstance;
}

export function renderCaptionRow(opts: CaptionRowOptions): HTMLElement {
  const row = document.createElement('div');
  row.className = 'blok-image-caption-row';
  row.appendChild(renderCaption(opts.caption));

  return row;
}

export interface AltPillOptions {
  alt?: string;
  onOpen(): void;
  isEditorOpen(): boolean;
  i18n?: I18nInstance;
}

export function renderAltPill(opts: AltPillOptions): HTMLButtonElement {
  const hasAlt = Boolean(opts.alt);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'blok-image-alt-pill';
  btn.setAttribute('data-action', 'alt-edit');
  btn.setAttribute('data-state', hasAlt ? 'set' : 'missing');
  btn.setAttribute('aria-pressed', hasAlt ? 'true' : 'false');

  if (hasAlt) {
    const label = document.createElement('span');
    label.className = 'blok-image-alt-pill__label';
    label.textContent = tr(opts.i18n, 'tools.image.altButton');
    btn.append(label);
  } else {
    const text = document.createElement('span');
    text.className = 'blok-image-alt-pill__text';
    text.textContent = tr(opts.i18n, 'tools.image.altAdd');
    btn.appendChild(text);
  }

  const hint = document.createElement('div');
  hint.className = 'blok-image-alt-hint';
  const title = document.createElement('strong');
  title.textContent = tr(opts.i18n, 'tools.image.altHintTitle');
  hint.append(title, document.createElement('br'), tr(opts.i18n, 'tools.image.altHintBody'));

  // Bound by hand, not via tooltipOnHover: its binding cannot be vetoed while the alt editor is open.
  const showHint = (): void => {
    if (opts.isEditorOpen()) return;
    tooltipShow(btn, hint, { align: 'start', gap: 4 });
  };
  btn.addEventListener('mouseenter', showHint);
  btn.addEventListener('mouseleave', () => tooltipHide());
  btn.addEventListener('blur', () => tooltipHide());

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    tooltipHide();
    opts.onOpen();
  });

  return btn;
}

export interface LightboxNavigationItem extends ImageEdits {
  url: string;
  alt?: string;
  fileName?: string;
  crop?: ImageCrop;
  /**
   * The inline thumbnail for this item, used to re-target the FLIP morph when
   * navigating. Closing the lightbox animates back into the current item's
   * thumbnail, not the one the lightbox was originally opened on.
   */
  origin?: HTMLElement;
}

export interface LightboxOptions extends ImageEdits {
  url: string;
  alt?: string;
  fileName?: string;
  /**
   * Non-destructive crop applied inline. When present, the lightbox mirrors
   * the same cropped view (wrapper + transformed inner img) so the preview
   * matches what the user sees in the editor.
   */
  crop?: ImageCrop;
  /**
   * Source element (the inline thumbnail) used for the FLIP open/close morph.
   * When omitted, the dialog cross-fades without a spatial transition.
   */
  origin?: HTMLElement;
  /**
   * Effective editor direction. Overrides the origin when a virtual or
   * programmatic lightbox has no reliable live owner.
   */
  direction?: 'ltr' | 'rtl';
  /** What pressed to open it. A finger or a pen keeps the bar on screen. */
  pointerType?: string;
  i18n?: I18nInstance;
  /** How host filters render. Default: built-ins only. */
  filters?: FilterSet;
  /**
   * Other images on the page, enabling prev/next navigation within the lightbox.
   * The entry at `startIndex` is the image the lightbox opens on; it should
   * match `url`. Nav UI is suppressed when `items.length` is < 2.
   */
  navigation?: {
    items: LightboxNavigationItem[];
    startIndex: number;
  };
}

const OPEN_DURATION = 360;
const CLOSE_DURATION = 280;
// Smooth ease-out-expo on open; symmetric material curve on close.
const OPEN_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CLOSE_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';

interface FlipTransform {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
}

function flipTransform(srcRect: DOMRect, destRect: DOMRect): FlipTransform {
  const sx = destRect.width > 0 ? srcRect.width / destRect.width : 1;
  const sy = destRect.height > 0 ? srcRect.height / destRect.height : 1;
  const srcCx = srcRect.left + srcRect.width / 2;
  const srcCy = srcRect.top + srcRect.height / 2;
  const destCx = destRect.left + destRect.width / 2;
  const destCy = destRect.top + destRect.height / 2;
  return { tx: srcCx - destCx, ty: srcCy - destCy, sx, sy };
}

function toTransform(t: FlipTransform): string {
  return `translate(${t.tx}px, ${t.ty}px) scale(${t.sx}, ${t.sy})`;
}

function canAnimate(el: Element): el is Element & { animate: HTMLElement['animate'] } {
  return typeof (el as HTMLElement).animate === 'function';
}

/** Notion's preview bar and cursor hide this long after the last pointer move. */
const LIGHTBOX_IDLE_MS = 2000;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const ZOOM_STEP = 0.25;
/** Notion's click zoom. */
const CLICK_ZOOM = 1.5;
// 100-pixel wheel tick multiplies zoom by (1 + ZOOM_STEP); small trackpad pinch deltas stay smooth.
const WHEEL_ZOOM_COEF = Math.log(1 + ZOOM_STEP) / 100;

export function openLightbox(opts: LightboxOptions): () => void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', tr(opts.i18n, 'tools.image.preview'));
  dialog.className = 'blok-image-lightbox';
  dialog.setAttribute(DATA_ATTR.themeScope, 'dark');
  const direction: TextDirection = syncPortalDirection(dialog, {
    direction: opts.direction,
    source: opts.origin,
  }) ?? 'ltr';

  const backdrop = document.createElement('div');
  backdrop.className = 'blok-image-lightbox__backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  // The bar is always dark, the veil is not: it takes the page's theme, as Notion's.
  backdrop.setAttribute(DATA_ATTR.themeScope, pageTheme());
  dialog.appendChild(backdrop);

  const navItems: LightboxNavigationItem[] = opts.navigation?.items ?? [];
  const hasNav = navItems.length > 1;
  const currentItem: LightboxNavigationItem = {
    url: opts.url,
    alt: opts.alt,
    fileName: opts.fileName,
    crop: opts.crop,
  };
  const navState = {
    index: hasNav ? Math.max(0, Math.min(navItems.length - 1, opts.navigation?.startIndex ?? 0)) : 0,
  };

  // displayState.el is the element that receives zoom/pan/FLIP transforms. When a crop
  // is active, the img already carries the `translate(-x%, -y%)` crop transform,
  // so we mount it inside a wrapper and animate the wrapper instead. Without a
  // crop, the img itself is the display element and keeps the legacy behavior.
  function buildDisplay(item: LightboxNavigationItem): HTMLElement {
    const el = document.createElement('img');
    el.setAttribute('src', item.url);
    el.setAttribute('alt', item.alt ?? '');
    el.draggable = false;
    const crop = item.crop;
    const edits = pickEdits(item);
    const geometry = readGeometry(edits);
    const { filter, strength, adjust } = readAdjust(edits);
    applyImageFilter(el, filter, adjust, strength, opts.filters);
    const markup = readMarkup(edits.markup);
    if (!isIdentity(geometry) || markup.length > 0) {
      const { w, h } = crop ?? { w: 100, h: 100 };
      return buildFrame(el, {
        natural: naturalOf(edits),
        geometry,
        crop,
        markup,
        className: 'blok-image-lightbox__image blok-image-lightbox__crop',
        role: 'lightbox-crop',
        // The img is absolute, so the frame has no content size of its own. Fit it like the
        // plain img: natural size at most, as far in from the screen's edges.
        onNatural: (n, frame) => {
          const o = orientedSize(n, geometry);
          const pxW = (w / 100) * o.w;
          const pxH = (h / 100) * o.h;
          // Inputs ride on custom properties: jsdom drops a literal min() width.
          frame.style.setProperty('--blok-image-frame-width', `${pxW}px`);
          frame.style.setProperty('--blok-image-frame-ratio', `${pxW / pxH}`);
          frame.style.setProperty('width', 'min(100vw - var(--_blok-lightbox-sides), (100vh - 64px) * var(--blok-image-frame-ratio), var(--blok-image-frame-width))');
        },
      });
    }
    if (!crop) {
      el.className = 'blok-image-lightbox__image';
      return el;
    }
    const { x, y, w, h, shape } = crop;
    const wrapper = document.createElement('div');
    wrapper.className = 'blok-image-lightbox__image blok-image-lightbox__crop';
    wrapper.setAttribute('data-role', 'lightbox-crop');
    wrapper.style.overflow = 'hidden';
    wrapper.style.aspectRatio = `${w} / ${h}`;
    if (shape) wrapper.setAttribute('data-shape', shape);
    el.style.display = 'block';
    el.style.maxWidth = 'none';
    el.style.width = `${(100 / w) * 100}%`;
    el.style.transform = `translate(-${x}%, -${y}%)`;
    bindIntrinsicAspect(el, wrapper, w, h);
    wrapper.appendChild(el);
    return wrapper;
  }

  const displayState: { el: HTMLElement } = { el: buildDisplay({ ...currentItem, ...pickEdits(opts) }) };

  const zoomState = { value: 1 };
  const panState = { x: 0, y: 0 };

  const applyTransform = (): void => {
    displayState.el.style.transform = `translate(${panState.x}px, ${panState.y}px) scale(${zoomState.value})`;
  };

  function panBounds(): { maxX: number; maxY: number } {
    const rect = displayState.el.getBoundingClientRect();
    // The dialog fills the screen. A wheel zoom keeps the pan inside what overflows it.
    const screen = dialog.getBoundingClientRect();
    return {
      maxX: Math.max(0, (rect.width - screen.width) / 2),
      maxY: Math.max(0, (rect.height - screen.height) / 2),
    };
  }

  function clampPan(p: { x: number; y: number }): { x: number; y: number } {
    const { maxX, maxY } = panBounds();
    return {
      x: Math.max(-maxX, Math.min(maxX, p.x)),
      y: Math.max(-maxY, Math.min(maxY, p.y)),
    };
  }

  const setZoom = (next: number, options: { preservePan?: boolean } = {}): void => {
    zoomState.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    if (options.preservePan) {
      const clamped = clampPan(panState);
      panState.x = clamped.x;
      panState.y = clamped.y;
    } else {
      panState.x = 0;
      panState.y = 0;
    }
    applyTransform();
    // The cursor reads it: zoom-in at fit, zoom-out when zoomed (Notion).
    dialog.toggleAttribute('data-zoomed', zoomState.value > 1);
    syncResetLabel();
    syncZoomDisabled();
  };

  applyTransform();

  const toolbar = renderLightboxToolbar({
    i18n: opts.i18n,
    getZoom: () => zoomState.value,
    setZoom,
    onDownload: () => {
      void downloadImage(currentItem.url, currentItem.fileName);
    },
    onCopyUrl: () => {
      const clip = (navigator as Navigator & { clipboard?: { writeText(text: string): Promise<void> } }).clipboard;
      void clip?.writeText(currentItem.url);
    },
    onCollapse: () => close(),
  });
  const syncResetLabel = (): void => {
    const reset = toolbar.querySelector<HTMLButtonElement>('[data-action="zoom-reset"]');
    if (reset) reset.textContent = `${Math.round(zoomState.value * 100)}%`;
  };
  const syncZoomDisabled = (): void => {
    const zoomOut = toolbar.querySelector<HTMLButtonElement>('[data-action="zoom-out"]');
    const zoomIn = toolbar.querySelector<HTMLButtonElement>('[data-action="zoom-in"]');
    if (zoomOut) zoomOut.disabled = zoomState.value <= ZOOM_MIN;
    if (zoomIn) zoomIn.disabled = zoomState.value >= ZOOM_MAX;
  };
  syncZoomDisabled();

  dialog.appendChild(displayState.el);
  dialog.appendChild(toolbar);

  // As Notion: no bar and no cursor until the pointer moves, and none again when it rests,
  // even over the bar or under a held button. Keyboard focus in the bar keeps it.
  // Only for a mouse: a finger sends no move before it presses, so it needs the bar in sight.
  const idle: { timer: ReturnType<typeof setTimeout> | null; mouse: boolean; blindPress: boolean } = {
    timer: null,
    mouse: opts.pointerType !== 'touch' && opts.pointerType !== 'pen'
      && !(typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches),
    blindPress: false,
  };
  const stopIdle = (): void => {
    if (idle.timer !== null) clearTimeout(idle.timer);
    idle.timer = null;
  };
  const rest = (): void => {
    const focused = document.activeElement;

    if (focused !== null && toolbar.contains(focused) && focused.matches(':focus-visible')) {
      wake();

      return;
    }
    stopIdle();
    dialog.setAttribute('data-idle', '');
    tooltipHide();
  };
  function wake(): void {
    stopIdle();
    dialog.removeAttribute('data-idle');
    if (idle.mouse) idle.timer = setTimeout(rest, LIGHTBOX_IDLE_MS);
  }
  const wakeByPointer = (event: PointerEvent): void => {
    idle.mouse = event.pointerType === 'mouse';
    wake();
  };

  dialog.toggleAttribute('data-idle', idle.mouse);
  dialog.addEventListener('pointermove', wakeByPointer);
  dialog.addEventListener('pointerdown', (event) => {
    idle.blindPress = event.pointerType !== 'mouse' && dialog.hasAttribute('data-idle');
    wakeByPointer(event);
  });
  toolbar.addEventListener('focusin', wake);
  // A tap on a bar that was out of sight only shows it. A key's click has no detail.
  toolbar.addEventListener('click', (event) => {
    if (!idle.blindPress || event.detail === 0) return;
    idle.blindPress = false;
    event.stopPropagation();
  }, true);

  function navigate(delta: number, source: 'click' | 'keyboard' = 'click'): void {
    if (!hasNav || animState.closing) return;
    const next = navState.index + delta;
    if (next < 0 || next >= navItems.length) return;
    navState.index = next;
    const item = navItems[next];
    currentItem.url = item.url;
    currentItem.alt = item.alt;
    currentItem.fileName = item.fileName;
    currentItem.crop = item.crop;
    retargetOrigin(item.origin ?? null);
    zoomState.value = 1;
    panState.x = 0;
    panState.y = 0;
    const prev = displayState.el;
    const fresh = buildDisplay(item);
    prev.replaceWith(fresh);
    displayState.el = fresh;
    applyTransform();
    syncResetLabel();
    syncZoomDisabled();
    syncNavDisabled();
    // The next image slides in from the inline end.
    const offset = inlineDelta(delta > 0 ? 160 : -160, direction);
    if (canAnimate(fresh)) {
      fresh.animate(
        [
          { opacity: 0, transform: `translate(${offset}px, 0px) scale(0.92)` },
          { opacity: 1, transform: 'translate(0px, 0px) scale(1)' },
        ],
        { duration: 380, easing: OPEN_EASING, fill: 'backwards' }
      );
    }
    const btn = nav?.querySelector<HTMLElement>(
      delta > 0 ? '[data-action="lightbox-next"]' : '[data-action="lightbox-prev"]'
    );
    if (btn && canAnimate(btn)) {
      if (source === 'keyboard') {
        const nudge = inlineDelta(delta > 0 ? 6 : -6, direction);
        btn.animate(
          [
            { transform: 'translateX(0) scale(1)' },
            { transform: `translateX(${nudge}px) scale(0.78)`, offset: 0.4 },
            { transform: 'translateX(0) scale(1)' },
          ],
          { duration: 320, easing: OPEN_EASING }
        );
      } else {
        btn.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(0.92)', offset: 0.5 },
            { transform: 'scale(1)' },
          ],
          { duration: 160, easing: OPEN_EASING }
        );
      }
    }
  }

  const nav = hasNav
    ? renderLightboxNav({
      i18n: opts.i18n,
      direction,
      onPrev: () => navigate(-1),
      onNext: () => navigate(1),
    })
    : null;
  if (nav) dialog.appendChild(nav);

  function syncNavDisabled(): void {
    if (!nav) return;
    const prevBtn = nav.querySelector<HTMLButtonElement>('[data-action="lightbox-prev"]');
    const nextBtn = nav.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    if (prevBtn) prevBtn.disabled = navState.index <= 0;
    if (nextBtn) nextBtn.disabled = navState.index >= navItems.length - 1;
  }
  syncNavDisabled();

  function isChromeTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false;
    if (toolbar.contains(target)) return true;
    if (nav && nav.contains(target)) return true;
    return false;
  }

  document.body.appendChild(dialog);
  /**
   * Promote to the CSS Top Layer so the lightbox stacks above every other
   * blok overlay (tooltips, popovers) and host-page content regardless of
   * z-index. Also tags the dialog with `data-blok-top-layer` which makes
   * the `[data-blok-interface], [data-blok-popover], [data-blok-top-layer]`
   * scoped tokens in colors.css resolve — without it the backdrop tint and
   * toolbar chrome render as `var(--…)` → unset → transparent.
   */
  promoteToTopLayer(dialog);

  const animState: { img: Animation | null; backdrop: Animation | null; toolbar: Animation | null; nav: Animation | null; closing: boolean } = {
    img: null,
    backdrop: null,
    toolbar: null,
    nav: null,
    closing: false,
  };
  const initialOrigin = opts.origin && opts.origin.isConnected ? opts.origin : null;
  const originState: { el: HTMLElement | null; prevOpacity: string } = {
    el: initialOrigin,
    prevOpacity: initialOrigin ? initialOrigin.style.opacity : '',
  };

  // Hidden only while the preview flies out of it or back: at rest Notion shows it behind the veil.
  const showOrigin = (): void => {
    if (originState.el) originState.el.style.opacity = originState.prevOpacity;
  };

  // Re-point the FLIP origin at the navigated item's thumbnail, so close morphs
  // into the image on screen.
  const retargetOrigin = (next: HTMLElement | null): void => {
    const target = next && next.isConnected ? next : null;
    if (target === originState.el) return;
    showOrigin();
    originState.el = target;
    originState.prevOpacity = target ? target.style.opacity : '';
  };

  const cancelRunning = (): void => {
    animState.img?.cancel();
    animState.backdrop?.cancel();
    animState.toolbar?.cancel();
    animState.nav?.cancel();
    animState.img = null;
    animState.backdrop = null;
    animState.toolbar = null;
    animState.nav = null;
  };

  const slideToolbar = (
    from: { opacity: number; y: number },
    to: { opacity: number; y: number },
    timing: KeyframeAnimationOptions
  ): Animation | null => {
    // A bar out of sight must not flash.
    if (dialog.hasAttribute('data-idle') || !canAnimate(toolbar)) return null;
    return toolbar.animate(
      [
        { opacity: from.opacity, transform: `translate(-50%, ${from.y}px)` },
        { opacity: to.opacity, transform: `translate(-50%, ${to.y}px)` },
      ],
      timing
    );
  };

  const slideNav = (
    from: { opacity: number; x: number },
    to: { opacity: number; x: number },
    timing: KeyframeAnimationOptions
  ): Animation | null => {
    if (!nav || !canAnimate(nav)) return null;
    return nav.animate(
      [
        { opacity: from.opacity, transform: `translate(${from.x}px, -50%)` },
        { opacity: to.opacity, transform: `translate(${to.x}px, -50%)` },
      ],
      timing
    );
  };

  const playOpen = (): void => {
    if (originState.el && canAnimate(displayState.el)) {
      const srcRect = originState.el.getBoundingClientRect();
      const destRect = displayState.el.getBoundingClientRect();
      if (srcRect.width > 0 && srcRect.height > 0 && destRect.width > 0 && destRect.height > 0) {
        const from = toTransform(flipTransform(srcRect, destRect));
        originState.el.style.opacity = '0';
        animState.img = displayState.el.animate(
          [{ transform: from }, { transform: 'translate(0px, 0px) scale(1)' }],
          { duration: OPEN_DURATION, easing: OPEN_EASING, fill: 'backwards' }
        );
        animState.img.onfinish = showOrigin;
      }
    }
    if (canAnimate(backdrop)) {
      animState.backdrop = backdrop.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: 260, easing: 'linear', fill: 'backwards' }
      );
    }
    animState.toolbar = slideToolbar(
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0 },
      { duration: 320, delay: 140, easing: OPEN_EASING, fill: 'backwards' }
    );
    animState.nav = slideNav(
      { opacity: 0, x: -12 },
      { opacity: 1, x: 0 },
      { duration: 320, delay: 140, easing: OPEN_EASING, fill: 'both' }
    );
  };

  const finalize = (): void => {
    stopIdle();
    document.removeEventListener('keydown', onKey);
    removeFromTopLayer(dialog);
    dialog.remove();
    showOrigin();
    previousFocus?.focus?.();
  };

  const closeFadeOnly = (): void => {
    if (!canAnimate(backdrop)) {
      finalize();
      return;
    }
    const a = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'linear', fill: 'forwards' });
    a.onfinish = finalize;
    a.oncancel = finalize;
    slideToolbar({ opacity: 1, y: 0 }, { opacity: 0, y: 12 }, { duration: 180, easing: CLOSE_EASING, fill: 'forwards' });
    slideNav({ opacity: 1, x: 0 }, { opacity: 0, x: -12 }, { duration: 180, easing: CLOSE_EASING, fill: 'forwards' });
  };

  const closeWithFlip = (originEl: HTMLElement): void => {
    const srcRect = originEl.getBoundingClientRect();
    if (srcRect.width === 0 || srcRect.height === 0) {
      finalize();
      return;
    }
    // Suppress the transform transition on .blok-image-lightbox__image so the
    // identity measurement and final-state commit below don't trigger a CSS
    // tween underneath the WAAPI animation.
    displayState.el.style.transition = 'none';
    // Capture the currently-displayed transform (may include user zoom/pan) so
    // the reverse-FLIP starts from where the image visually is right now.
    const current = displayState.el.style.transform || 'translate(0px, 0px) scale(1)';
    // Measure the identity rect (transform=none) so we can map dest→source.
    displayState.el.style.transform = 'none';
    const identRect = displayState.el.getBoundingClientRect();
    displayState.el.style.transform = current;
    const to = toTransform(flipTransform(srcRect, identRect));
    const source: HTMLElement = originEl;

    source.style.opacity = '0';
    // Lock the final visible state on the inline style so there is no snap
    // back to identity after WAAPI releases its hold.
    displayState.el.style.transform = to;
    const anim = displayState.el.animate(
      [{ transform: current }, { transform: to }],
      { duration: CLOSE_DURATION, easing: CLOSE_EASING, fill: 'forwards' }
    );
    anim.onfinish = finalize;
    anim.oncancel = finalize;

    if (canAnimate(backdrop)) {
      backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_DURATION, easing: 'linear', fill: 'forwards' });
    }
    slideToolbar({ opacity: 1, y: 0 }, { opacity: 0, y: 12 }, { duration: 200, easing: CLOSE_EASING, fill: 'forwards' });
    slideNav({ opacity: 1, x: 0 }, { opacity: 0, x: -12 }, { duration: 200, easing: CLOSE_EASING, fill: 'forwards' });
  };

  const close = (): void => {
    if (animState.closing) return;
    animState.closing = true;
    layer.end();
    cancelRunning();
    if (originState.el && canAnimate(displayState.el)) closeWithFlip(originState.el);
    else closeFadeOnly();
  };

  playOpen();

  const layer = openLayer({
    kind: 'preview',
    coversWindow: true,
    element: dialog,
    from: [opts.origin, previousFocus, lastPointerPress.target],
    close,
  });

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' || event.key === ' ') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setZoom(zoomState.value + ZOOM_STEP);
      return;
    }
    if (event.key === '-') {
      event.preventDefault();
      setZoom(zoomState.value - ZOOM_STEP);
      return;
    }
    const step = hasNav ? logicalArrow(event.key, direction) : null;
    if (step !== null) {
      event.preventDefault();
      navigate(step === 'forward' ? 1 : -1, 'keyboard');
      return;
    }
  };

  const DRAG_THRESHOLD = 3;
  const dragState = {
    pointerDown: false,
    dragging: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  };

  /**
   * Stop `mousedown` from bubbling out of the dialog (except on the toolbar,
   * whose buttons need their own mousedown for focus/click behavior). Without
   * this, document-level handlers — notably `RectangleSelection` on
   * `document.body` — see drags inside the lightbox as drags on the editor
   * underneath and start a rubber-band block selection behind the dialog.
   */
  dialog.addEventListener('mousedown', (event: MouseEvent) => {
    if (isChromeTarget(event.target)) return;
    event.stopPropagation();
  });

  // Eats the click that ends a drag, so the drag does not close the lightbox.
  const swallowState: { listener: ((e: MouseEvent) => void) | null } = { listener: null };
  const stopSwallowing = (): void => {
    if (swallowState.listener === null) return;
    dialog.removeEventListener('click', swallowState.listener, true);
    swallowState.listener = null;
  };

  dialog.addEventListener('pointerdown', (event: PointerEvent) => {
    // A drag that ended with no click must not eat this new press's click.
    stopSwallowing();
    if (isChromeTarget(event.target)) return;
    dragState.pointerDown = true;
    dragState.dragging = false;
    dragState.startX = event.clientX;
    dragState.startY = event.clientY;
    dragState.originX = panState.x;
    dragState.originY = panState.y;
    dialog.setPointerCapture(event.pointerId);
  });

  dialog.addEventListener('pointermove', (event: PointerEvent) => {
    if (!dragState.pointerDown) return;
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    if (!dragState.dragging && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      dragState.dragging = true;
      dialog.classList.add('is-dragging');
    }
    // Notion pans only a zoomed picture, by the travel over the zoom: 80px at 150% moves 53.33.
    if (!dragState.dragging || zoomState.value <= 1) return;
    panState.x = dragState.originX + dx / zoomState.value;
    panState.y = dragState.originY + dy / zoomState.value;
    applyTransform();
  });

  const endDrag = (event: PointerEvent): void => {
    if (!dragState.pointerDown) return;
    dragState.pointerDown = false;
    dialog.classList.remove('is-dragging');
    if (dragState.dragging) {
      dragState.dragging = false;
      // The picture stays where it was panned, as in Notion.
      // A cancelled pointer is never followed by a click.
      if (event.type !== 'pointerup') return;
      const swallow = (e: MouseEvent): void => {
        if (isChromeTarget(e.target)) return;
        e.stopPropagation();
        stopSwallowing();
      };
      swallowState.listener = swallow;
      dialog.addEventListener('click', swallow, true);
    }
  };

  dialog.addEventListener('pointerup', endDrag);
  dialog.addEventListener('pointercancel', endDrag);

  const wheelIdle: { timer: ReturnType<typeof setTimeout> | null } = { timer: null };
  dialog.addEventListener('wheel', (event: WheelEvent) => {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * WHEEL_ZOOM_COEF);
    const prevZoom = zoomState.value;
    const nextZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, prevZoom * factor));
    const k = nextZoom / prevZoom;
    // Anchor the zoom around the cursor: keep the image pixel under the cursor fixed on screen.
    const rect = dialog.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    panState.x = dx * (1 - k) + panState.x * k;
    panState.y = dy * (1 - k) + panState.y * k;
    // Skip the transform transition for each wheel tick — it makes continuous
    // scroll/pinch zoom feel laggy. Button zoom keeps the bounce.
    dialog.classList.add('is-wheel-zooming');
    if (wheelIdle.timer !== null) clearTimeout(wheelIdle.timer);
    wheelIdle.timer = setTimeout(() => {
      dialog.classList.remove('is-wheel-zooming');
      wheelIdle.timer = null;
    }, 120);
    setZoom(nextZoom, { preservePan: true });
  }, { passive: false });

  // Notion: a click on the picture zooms to 150% and back; a click beside it closes.
  dialog.addEventListener('click', (event) => {
    if (isChromeTarget(event.target)) return;
    const box = displayState.el.getBoundingClientRect();
    const onPicture = box.width > 0 && box.height > 0
      && event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom;

    if (!onPicture) {
      close();
      return;
    }
    setZoom(zoomState.value > 1 ? 1 : CLICK_ZOOM);
  });
  document.addEventListener('keydown', onKey);
  dialog.focus();

  return close;
}

interface LightboxToolbarOptions {
  i18n?: I18nInstance;
  getZoom(): number;
  setZoom(next: number): void;
  onDownload(): void;
  onCopyUrl(): void;
  onCollapse(): void;
}

function renderLightboxToolbar(opts: LightboxToolbarOptions): HTMLElement {
  const bar = document.createElement('div');
  bar.setAttribute('data-role', 'lightbox-toolbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', tr(opts.i18n, 'tools.image.previewControls'));
  bar.className = 'blok-image-lightbox__bar';
  bar.addEventListener('click', (event) => event.stopPropagation());

  const iconMinus = IconMinus16;
  const iconPlus = IconPlus16;
  const iconDownload = IconDownload16;
  const iconCopy = IconLink16;
  const iconCollapse = IconCollapseFullscreen16;

  appendLightboxButton(bar, {
    action: 'zoom-out',
    label: tr(opts.i18n, 'tools.image.zoomOut'),
    shortcut: '−',
    html: iconMinus,
    onClick: () => opts.setZoom(opts.getZoom() - ZOOM_STEP),
  });
  appendLightboxButton(bar, {
    action: 'zoom-reset',
    label: tr(opts.i18n, 'tools.image.resetZoom'),
    html: '100%',
    onClick: () => opts.setZoom(1),
    extraClass: 'blok-image-lightbox__zoom-label',
  });
  appendLightboxButton(bar, {
    action: 'zoom-in',
    label: tr(opts.i18n, 'tools.image.zoomIn'),
    shortcut: '+',
    html: iconPlus,
    onClick: () => opts.setZoom(opts.getZoom() + ZOOM_STEP),
  });

  appendLightboxDivider(bar);

  appendLightboxButton(bar, {
    action: 'lightbox-download',
    label: tr(opts.i18n, 'tools.image.download'),
    html: iconDownload,
    onClick: opts.onDownload,
  });
  appendLightboxButton(bar, {
    action: 'lightbox-copy-url',
    label: tr(opts.i18n, 'tools.image.copyUrl'),
    html: iconCopy,
    onClick: opts.onCopyUrl,
  });
  appendLightboxButton(bar, {
    action: 'lightbox-collapse',
    label: tr(opts.i18n, 'tools.image.exitFullscreen'),
    shortcut: 'Esc',
    html: iconCollapse,
    onClick: opts.onCollapse,
  });

  return bar;
}

function appendLightboxDivider(parent: HTMLElement): void {
  const d = document.createElement('div');
  d.className = 'blok-image-lightbox__divider';
  d.setAttribute('aria-hidden', 'true');
  parent.appendChild(d);
}

interface LightboxNavOptions {
  i18n?: I18nInstance;
  direction: TextDirection;
  onPrev(): void;
  onNext(): void;
}

function renderLightboxNav(opts: LightboxNavOptions): HTMLElement {
  // In RTL the sequence runs leftward: next is ArrowLeft and points left.
  const isRtl = opts.direction === 'rtl';
  const nav = document.createElement('div');
  nav.setAttribute('data-role', 'lightbox-nav');
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', tr(opts.i18n, 'tools.image.navigationControls'));
  nav.className = 'blok-image-lightbox__nav';
  nav.addEventListener('click', (event) => event.stopPropagation());

  appendLightboxButton(nav, {
    action: 'lightbox-prev',
    label: tr(opts.i18n, 'tools.image.previousImage'),
    shortcut: isRtl ? '→' : '←',
    html: isRtl ? IconChevronRight16 : IconChevronLeft16,
    onClick: opts.onPrev,
    tooltipPlacement: isRtl ? 'left' : 'right',
  });
  appendLightboxButton(nav, {
    action: 'lightbox-next',
    label: tr(opts.i18n, 'tools.image.nextImage'),
    shortcut: isRtl ? '←' : '→',
    html: isRtl ? IconChevronLeft16 : IconChevronRight16,
    onClick: opts.onNext,
    tooltipPlacement: isRtl ? 'left' : 'right',
  });

  return nav;
}

interface LightboxButtonSpec {
  action: string;
  label: string;
  shortcut?: string;
  html: string;
  onClick(): void;
  extraClass?: string;
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right';
}

function buildLightboxTooltipContent(label: string, shortcut?: string): HTMLElement | string {
  if (shortcut === undefined) return label;
  const root = document.createElement('span');
  root.className = 'blok-image-lightbox-tooltip';
  root.setAttribute(DATA_ATTR.themeScope, 'dark');
  root.append(document.createTextNode(label));
  const kbd = document.createElement('span');
  kbd.className = 'blok-image-lightbox-tooltip__shortcut';
  kbd.textContent = shortcut;
  root.appendChild(kbd);
  return root;
}

function appendLightboxButton(parent: HTMLElement, spec: LightboxButtonSpec): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('data-action', spec.action);
  btn.setAttribute('aria-label', spec.label);
  btn.className = spec.extraClass
    ? `blok-image-lightbox__btn ${spec.extraClass}`
    : 'blok-image-lightbox__btn';
  btn.innerHTML = spec.html;
  tooltipOnHover(btn, buildLightboxTooltipContent(spec.label, spec.shortcut), { placement: spec.tooltipPlacement ?? 'top' });
  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    tooltipHide();
    spec.onClick();
  });
  parent.appendChild(btn);
}

export interface OverlayState {
  alignment: ImageAlign;
  captionVisible: boolean;
  size: ImageSize;
}

/**
 * Below this figure width the overlay collapses to just the "..." button.
 * The medium-tier row is ~130px; collapse when it can't fit with breathing room.
 */
export const OVERLAY_COMPACT_THRESHOLD = 230;
/**
 * From this figure width the bar adds full screen and download.
 * Must match the caption's @container step in image.css.
 */
export const OVERLAY_MEDIUM_THRESHOLD = 360;
/** From this figure width the bar shows every action. The full row is ~214px wide. */
export const OVERLAY_FULL_THRESHOLD = 520;
/**
 * Below this figure height the overlay collapses too — a short image can't
 * fit the ~46px toolbar row without colliding with the resize handles.
 */
export const OVERLAY_COMPACT_HEIGHT_THRESHOLD = 80;

/**
 * Predict whether an image would still render too short at full container
 * width (data-size="full"). Used to force the layout to full + compact
 * overlay for banner-shaped / tiny-natural images that otherwise collide
 * with the resize handles and toolbar row.
 */
export function isTinyImage(
  naturalWidth: number,
  naturalHeight: number,
  containerWidth: number,
  heightThreshold: number = OVERLAY_COMPACT_HEIGHT_THRESHOLD
): boolean {
  if (naturalWidth <= 0 || naturalHeight <= 0 || containerWidth <= 0) return false;
  const fullWidthHeight = containerWidth * (naturalHeight / naturalWidth);
  return fullWidthHeight < heightThreshold;
}

/**
 * Flag the block root for auto-full layout when the source image is too
 * short to host the toolbar + resize handles at its default size. CSS keys
 * off the attribute to override `data-size` and stretch the figure to the
 * full container width.
 */
export function applyAutoFull(
  root: HTMLElement,
  img: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
  containerWidth: number
): void {
  if (isTinyImage(img.naturalWidth, img.naturalHeight, containerWidth)) {
    root.setAttribute('data-auto-full', 'true');
  } else {
    root.removeAttribute('data-auto-full');
  }
}

export type OverlayTier = 'full' | 'large' | 'medium' | 'compact';

/**
 * Classify the overlay into a size tier from the figure's rendered size and
 * stamp it as `data-tier`. Controls never scale — each tier shows fewer of
 * them inline instead. `data-compact` is kept in sync as an alias for the
 * compact tier (existing CSS/tests key off it).
 */
function classifyOverlayTier(width: number, height?: number): OverlayTier {
  const tooNarrow = width > 0 && width < OVERLAY_COMPACT_THRESHOLD;
  const tooShort = height !== undefined && height > 0 && height < OVERLAY_COMPACT_HEIGHT_THRESHOLD;
  if (tooNarrow || tooShort) return 'compact';
  if (width > 0 && width < OVERLAY_MEDIUM_THRESHOLD) return 'medium';
  if (width > 0 && width < OVERLAY_FULL_THRESHOLD) return 'large';
  return 'full';
}

export function updateOverlayTier(overlay: HTMLElement, width: number, height?: number): void {
  const tier = classifyOverlayTier(width, height);
  overlay.setAttribute('data-tier', tier);
  if (tier === 'compact') {
    overlay.setAttribute('data-compact', 'true');
  } else {
    overlay.removeAttribute('data-compact');
  }
}

export interface OverlayOptions {
  state: OverlayState;
  onAlign(next: ImageAlign): void;
  onSize(next: ImageSize): void;
  onReplace(): void;
  onDelete(): void;
  onDownload(): void;
  onFullscreen(): void;
  onCopyUrl(): void;
  onToggleCaption(): void;
  onCrop(): void;
  i18n?: I18nInstance;
}

/**
 * Data-action naming stays stable for test & user-code targeting.
 * Additional visual-only elements carry their own class names.
 */
export function renderOverlay(opts: OverlayOptions): HTMLElement {
  const root = document.createElement('div');
  root.setAttribute('data-role', 'image-overlay');
  root.className = 'blok-image-toolbar';

  const layout = appendIsland(root, 'layout');
  appendAlignCtrl(layout, opts);
  appendSimpleButton(layout, {
    action: 'caption-toggle',
    label: tr(opts.i18n, 'tools.image.toggleCaption'),
    pressed: opts.state.captionVisible,
    icon: IconCaption16,
    onClick: opts.onToggleCaption,
  });

  const edit = appendIsland(root, 'edit');
  appendSimpleButton(edit, {
    action: 'crop',
    label: tr(opts.i18n, 'tools.image.crop'),
    icon: IconSliders16,
    onClick: opts.onCrop,
  });
  appendSimpleButton(edit, {
    action: 'replace',
    label: tr(opts.i18n, 'tools.image.replace'),
    icon: IconReplace16,
    onClick: opts.onReplace,
  });

  const view = appendIsland(root, 'view');
  appendSimpleButton(view, {
    action: 'fullscreen',
    label: tr(opts.i18n, 'tools.image.viewFullscreen'),
    icon: IconExpandFullscreen16,
    onClick: opts.onFullscreen,
  });
  appendSimpleButton(view, {
    action: 'download',
    label: tr(opts.i18n, 'tools.image.downloadOriginal'),
    icon: IconDownload16,
    onClick: opts.onDownload,
  });

  const moreLabel = tr(opts.i18n, 'tools.image.moreOptions');
  const more = document.createElement('button');
  more.type = 'button';
  more.setAttribute('data-action', 'more');
  more.setAttribute('aria-label', moreLabel);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = IconDotsHorizontal16;
  tooltipOnHover(more, moreLabel, { placement: 'top' });
  view.appendChild(more);

  // Delete is reachable from the popover; expose an invisible legacy button for consumers/tests.
  const deleteAlias = document.createElement('button');
  deleteAlias.type = 'button';
  deleteAlias.setAttribute('data-action', 'delete');
  deleteAlias.setAttribute('aria-label', tr(opts.i18n, 'blockSettings.delete'));
  deleteAlias.className = 'blok-image-toolbar__alias is-danger';
  deleteAlias.style.display = 'none';
  deleteAlias.addEventListener('click', (event) => {
    event.stopPropagation();
    opts.onDelete();
  });
  root.appendChild(deleteAlias);

  return root;
}

/** Shows `alignment` on the toolbar's align button and in its list. */
export function syncAlignCtrl(overlay: HTMLElement, alignment: ImageAlign): void {
  const trigger = overlay.querySelector<HTMLElement>('[data-action="align-trigger"]');

  if (trigger === null || trigger.getAttribute('data-current') === alignment) return;
  trigger.setAttribute('data-current', alignment);
  trigger.innerHTML = ALIGN_ICON[alignment];
  for (const value of ['left', 'center', 'right'] as ImageAlign[]) {
    overlay.querySelector(`[data-action="align-${value}"]`)?.setAttribute('aria-pressed', String(value === alignment));
  }
}

function appendAlignCtrl(parent: HTMLElement, opts: OverlayOptions): void {
  const wrapper = document.createElement('div');
  wrapper.className = 'blok-image-toolbar__align';
  wrapper.style.position = 'relative';

  const current = opts.state.alignment;
  const alignmentText = tr(opts.i18n, 'tools.image.alignment');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.setAttribute('data-action', 'align-trigger');
  trigger.setAttribute('data-current', current);
  trigger.setAttribute('aria-label', alignmentText);
  trigger.setAttribute('aria-haspopup', 'true');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = ALIGN_ICON[current];
  tooltipOnHover(trigger, alignmentText, { placement: 'top' });
  wrapper.appendChild(trigger);

  const popover = document.createElement('div');
  popover.setAttribute('data-role', 'align-popover');
  popover.setAttribute('role', 'group');
  popover.setAttribute('aria-label', alignmentText);
  popover.className = 'blok-image-toolbar__align-popover';
  popover.hidden = true;

  for (const value of ['left', 'center', 'right'] as ImageAlign[]) {
    const label = alignLabel(opts.i18n, value);
    const option = document.createElement('button');
    option.type = 'button';
    option.setAttribute('data-action', `align-${value}`);
    option.setAttribute('aria-label', label);
    option.setAttribute('aria-pressed', current === value ? 'true' : 'false');
    option.innerHTML = ALIGN_ICON[value];
    tooltipOnHover(option, label, { placement: 'top' });
    option.addEventListener('click', (event) => {
      event.stopPropagation();
      tooltipHide();
      closePopover();
      opts.onAlign(value);
    });
    popover.appendChild(option);
  }

  wrapper.appendChild(popover);
  parent.appendChild(wrapper);

  const layer: { unregister: (() => void) | null } = { unregister: null };

  const onOutside = (event: MouseEvent): void => {
    if (popover.hidden) return;
    const target = event.target as Node | null;
    if (target && wrapper.contains(target)) return;
    closePopover();
  };

  const imageRoot = (): HTMLElement | null => wrapper.closest<HTMLElement>('[data-blok-tool="image"]');

  const openPopover = (): void => {
    if (!popover.hidden) return;
    popover.hidden = false;
    popover.setAttribute('data-blok-popover-opened', 'true');
    imageRoot()?.setAttribute('data-align-open', 'true');
    trigger.setAttribute('aria-expanded', 'true');
    tooltipHide();
    // The layer stack takes Escape in capture, before the block holder's
    // handler would also enter navigation mode on the same press.
    layer.unregister = registerLayer({ element: popover, anchor: trigger, outside: false, onDismiss: closePopover });
    document.addEventListener('mousedown', onOutside);
  };

  function closePopover(): void {
    if (popover.hidden) return;
    popover.hidden = true;
    popover.removeAttribute('data-blok-popover-opened');
    imageRoot()?.removeAttribute('data-align-open');
    trigger.setAttribute('aria-expanded', 'false');
    layer.unregister?.();
    layer.unregister = null;
    document.removeEventListener('mousedown', onOutside);
  }

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (popover.hidden) openPopover();
    else closePopover();
  });
}

function appendIsland(parent: HTMLElement, name: 'layout' | 'edit' | 'view'): HTMLElement {
  const island = document.createElement('div');
  island.className = 'blok-image-toolbar__island';
  island.setAttribute('data-island', name);
  parent.appendChild(island);

  return island;
}

interface SimpleButtonSpec {
  action: string;
  label: string;
  icon: string;
  onClick(): void;
  pressed?: boolean;
}

function appendSimpleButton(parent: HTMLElement, spec: SimpleButtonSpec): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', spec.label);
  btn.setAttribute('data-action', spec.action);
  if (spec.pressed !== undefined) {
    btn.setAttribute('aria-pressed', spec.pressed ? 'true' : 'false');
  }
  btn.innerHTML = spec.icon;
  tooltipOnHover(btn, spec.label, { placement: 'top' });
  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    tooltipHide();
    spec.onClick();
  });
  parent.appendChild(btn);
}
