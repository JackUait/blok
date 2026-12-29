import { describeImage } from '../../shared/tool-descriptions/image';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { BLOK_HOSTED_IMAGE_ATTR, imageClipboardHtml } from '../../shared/clipboard-html';
import { IMAGE_ACTION_HANDLERS } from '../../shared/tool-actions/image';
import { isSafeImageUrl } from '../../shared/url-policy';
import { MEDIA_ACTION_HANDLERS } from '../../shared/tool-actions/media';
import { imageSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  AssetKind,
  BlockTool,
  BlockToolConstructorOptions,
  PasteConfig,
  PasteEvent,
  ToolboxConfig,
  API,
  BlockAPI,
  FilePasteEvent,
  HTMLPasteEvent,
  PatternPasteEvent,
  SanitizerConfig,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import type {
  ImageAlignment,
  ImageConfig,
  ImageCrop,
  ImageData,
  ImageFrame,
  ImageSize,
} from '../../../types/tools/image';
import {
  IconAlignCenter20,
  IconAlignLeft20,
  IconAlignRight20,
  IconCaption20,
  IconCopy20,
  IconSliders20,
  IconDownload20,
  IconExpandFullscreen20,
  IconImage20,
  IconReplace20,
} from '../../components/icons';
import { DEFAULT_RELOAD_ATTEMPTS, MIN_WIDTH_PERCENT, RESEND_STAGE_MS, URL_PATTERN } from './constants';
import { syncMediaHeight } from './media-height';
import { applyTones, pictureKey, sampleToneGrid, stampTones, type ToneMap } from './tone-sampler';
import type { ToneGrid } from './tone';
import { renderEmptyState, type EmptyStateElement } from './empty-state';
import { uploadErrorMessage } from '../../components/utils/upload-error-message';
import { resolveUploadError } from '../../components/utils/media-upload-error';
import { pickDisplayMaxSize } from '../../components/utils/max-size';
import { renderErrorState, startSending } from './error-state';
import { ImageError } from './errors';
import { attachHeightResizeHandle, attachResizeHandle, type ResizeEdge } from './resizer';
import { FULL_WIDTH_HEIGHT_PX, FULL_WIDTH_MAX_HEIGHT_PX, FULL_WIDTH_MIN_HEIGHT_PX, pageWidthPx, showFullWidth, showOverColumn, watchFullWidth } from './full-width';
import { resizeFloorPx } from './resize-floor';
import { widthForAspectChange } from './crop-math';
import { readGeometry, geometryFields, orientedSize } from './geometry';
import { readAdjust, adjustFields, resolveFilters, type FilterSet } from './adjust';
import {
  applyAutoFull,
  openLightbox,
  renderAltPill,
  renderCaptionRow,
  renderImage,
  renderOverlay,
  syncAlignCtrl,
  updateOverlayTier,
} from './ui';
import type { DarkroomResult } from './darkroom';
import { imageEditor } from './editor-loader';
import { naturalOf, pickEdits, type ImageEdits } from './image-view';
import { markupFields, readMarkup } from './markup/model';
import { openAltPopover } from './alt-popover';
import { probeImageDimensions } from './probe-dimensions';
import { renderUploadingState, type UploadingStateElement } from './uploading-state';
import { readVariants } from '../../shared/read-variants';
import { Uploader, isDataUrl, type UploadResult } from './uploader';
import { convertGifToWebm } from './gif-to-webm';
import { downloadImage } from './download';
import { resolveConvertedUploader } from './converted-uploader';
import { tr } from './i18n';
import { deliverToRebuiltBlock, isStillInDocument, putBackOnRebuiltBlock, writeDerived } from './detached-upload';
import { imageScene, renderImagePreview } from './preview';
import { figureInsets } from './figure-insets';
import { overrideStatic } from '../../components/utils/override-static';
import type { LazySheet } from '../../components/utils/lazy-styles';
import { log } from '../../components/utils/logger';
import type { OnDemand } from '../../components/utils/on-demand';
import { createSafeObjectUrl } from '../../shared/safe-object-url';
import { menuWidthPx } from '../../components/utils/popover/menu-width';
import { hugPlate } from '../../components/utils/plate-hug';

type ToolState = 'EMPTY' | 'LOADING' | 'RENDERED' | 'ERROR';

/** A link job. `upload` is the host's answer for a pasted link; a retry reuses it. */
type UrlSource = { kind: 'url'; url: string; upload?: Promise<boolean> };

function canAnimate(el: Element | null): el is Element & { animate: HTMLElement['animate'] } {
  return el != null && typeof (el as HTMLElement).animate === 'function';
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

/** A failed upload the card showed, kept so a rebuilt block (undo, redo) shows it again. */
interface KeptFailure {
  source: { kind: 'file'; file: File } | UrlSource;
  message: string;
  preview: string | null;
  previewFile: File | null;
  tries: number;
  /** `data.url` while the card is up; a rebuilt block with another url shows that instead. */
  url: string;
}

/**
 * Keyed by the tool's api object (one per tool per editor), then by block id. Memory only:
 * the File must never reach saved data.
 */
const keptFailures = new WeakMap<API, Map<string, KeptFailure>>();

const isSvgFile = (file: File): boolean => file.type.split(';')[0].trim().toLowerCase() === 'image/svg+xml';

const mergeToolActionHandlers = () => ({ ...MEDIA_ACTION_HANDLERS.image, ...IMAGE_ACTION_HANDLERS });

type ImageToolActionHandlers = ReturnType<typeof mergeToolActionHandlers>;

// Merged on first read: es2017 lowers a module-level spread to Object.assign, a call bundlers keep.
const merged: { actionHandlers?: ImageToolActionHandlers } = {};

export class ImageTool implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'image';
  }

  /** Core loads these before the first render. Subclasses inherit it. */
  public static get 'blok.toolSheets'(): LazySheet[] {
    return ['media'];
  }

  /** Core downloads these while an editable page is idle. */
  public static get 'blok.editingParts'(): Array<OnDemand<unknown>> {
    return [imageEditor, imageScene];
  }

  public static get describe(): typeof describeImage {
    return describeImage;
  }

  public static set describe(value: typeof describeImage) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): ImageToolActionHandlers {
    merged.actionHandlers ??= mergeToolActionHandlers();

    return merged.actionHandlers;
  }

  public static set actionHandlers(value: ImageToolActionHandlers) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly config: ImageConfig;
  private readonly filters: FilterSet;
  private readonly uploader: Uploader;
  private data: ImageData;
  private readOnly: boolean;
  private root: HTMLElement | null = null;
  private captionEl: HTMLElement | null = null;
  private state: ToolState = 'EMPTY';
  private emptyStateEl: EmptyStateElement | null = null;
  private uploadingEl: UploadingStateElement | null = null;
  private resizeDetach: (() => void)[] = [];
  private fullWidthWatching = false;
  private overlayResizeObserver: ResizeObserver | null = null;
  private slotObserver: ResizeObserver | null = null;
  private toneGrid: ToneGrid | null = null;
  /** The picture `toneGrid` and `tones` were read from; a re-render of the same one reuses them. */
  private toneKey: string | null = null;
  private tones: ToneMap = {};
  private cropDetach: (() => void) | null = null;
  /** Set while the image editor downloads after a click. It then stands in `cropDetach`. */
  private editorWait: (() => void) | null = null;
  private altPopoverDetach: (() => void) | null = null;
  private errorMessage: string | null = null;
  private lastFileName: string | null = null;
  private lastSource: { kind: 'file'; file: File } | UrlSource | null = null;
  private brokenImage = false;
  private retrying = false;
  /** Tries of the current upload, the first one included. */
  private uploadTries = 1;
  /** When the running resend started; a failure that comes sooner waits for the stage. */
  private sendStartedAt: number | null = null;
  private sendProgress: ((percent: number) => void) | null = null;
  private heldFailure: ReturnType<typeof setTimeout> | null = null;
  /** The next error card ends a resend. */
  private resentFailure = false;
  /** How far (%) the ended resend's fill had reached. */
  private drainFrom = 0;
  /** Where the resend's thumbnail sat; the picture it brought back opens from there. */
  private landFrom: DOMRect | null = null;
  /** A broken image's Retry is reloading; the card stays up until it loads or fails. */
  private mending = false;
  private reloadAttempts = 0;
  /** The next load is a fresh upload's: size the picture to its natural width once. */
  private fitOnLoad = false;
  private converting = false;
  /** Counts GIF conversions; a conversion whose number is no longer current was cancelled or replaced. */
  private conversionJob = 0;
  /** Set by `removed()`: this instance is no longer the document's block. */
  private detached = false;
  /** Object URL of the picked file shown in the failure notice; freed when the failure ends. */
  private failurePreview: string | null = null;
  private failurePreviewFile: File | null = null;
  /** A kept failure was restored; `rendered()` reports it to the save notice. */
  private reportOnRendered = false;
  /** Put back with the old `url` when an entered link fails. */
  private variantsBeforeLink: ImageData['variants'];

  constructor(options: BlockToolConstructorOptions<ImageData, ImageConfig>) {
    this.api = options.api;
    this.block = options.block;
    this.config = options.config ?? {};
    this.filters = resolveFilters(this.config.filters);
    this.readOnly = options.readOnly;
    const { markup, ...rest } = options.data ?? { url: '' };

    // Read once here: readMarkup mints a new id for an item without one, so save() must not be the first to read.
    this.data = { ...rest, url: rest.url ?? '', variants: readVariants(rest.variants), ...markupFields(readMarkup(markup)) };
    this.state = this.data.url ? 'RENDERED' : 'EMPTY';
    this.uploader = new Uploader(this.config, this.api.uploader, () => this.api.config?.media);
    this.restoreKeptFailure();
  }

  private restoreKeptFailure(): void {
    const kept = keptFailures.get(this.api)?.get(this.block.id);

    if (kept === undefined || kept.url !== this.data.url) return;
    // A deleted block's preview was freed; the undone one gets a fresh one.
    if (kept.preview === null && kept.previewFile !== null && !isSvgFile(kept.previewFile)) {
      kept.preview = createSafeObjectUrl(kept.previewFile);
    }
    this.state = 'ERROR';
    this.errorMessage = kept.message;
    this.lastSource = kept.source;
    this.lastFileName = kept.source.kind === 'file' ? kept.source.file.name : null;
    this.failurePreview = kept.preview;
    this.failurePreviewFile = kept.previewFile;
    this.uploadTries = kept.tries;
    this.reportOnRendered = true;
  }

  /** Reported here, not on construction: replacing a block runs the old one's `removed()`, which clears it. */
  public rendered(): void {
    if (!this.reportOnRendered) return;
    this.reportOnRendered = false;
    if (this.state !== 'ERROR' || this.lastSource === null) return;
    this.reportUploadFailure(this.lastSource.kind === 'url' ? this.lastSource.url : undefined);
  }

  private keepFailure(url: string): void {
    const source = this.lastSource;

    if (source === null || this.errorMessage === null) return;
    const byBlock = keptFailures.get(this.api) ?? new Map<string, KeptFailure>();

    this.revokeKeptPreview(byBlock.get(this.block.id));
    byBlock.set(this.block.id, {
      source,
      message: this.errorMessage,
      preview: this.failurePreview,
      previewFile: this.failurePreviewFile,
      tries: this.uploadTries,
      url,
    });
    keptFailures.set(this.api, byBlock);
  }

  /** The user left the card (Replace, Cancel): a rebuilt block must not bring it back. */
  private dropKeptFailure(): void {
    const byBlock = keptFailures.get(this.api);

    this.revokeKeptPreview(byBlock?.get(this.block.id));
    byBlock?.delete(this.block.id);
  }

  /**
   * The block is gone but undo can bring it back: keep the failure, free its preview.
   * Only a mounted card holds a blob url, so deleted cards never pile them up.
   */
  private freeKeptPreview(): void {
    const kept = keptFailures.get(this.api)?.get(this.block.id);

    if (kept === undefined) return;
    this.revokeKeptPreview(kept);
    kept.preview = null;
  }

  /** The preview this instance still shows is freed by {@link releaseFailurePreview} instead. */
  private revokeKeptPreview(kept: KeptFailure | undefined): void {
    if (kept?.preview != null && kept.preview !== this.failurePreview) URL.revokeObjectURL(kept.preview);
  }

  /**
   * The caption as typed so far: `data.caption` only catches up on blur, and
   * a save before that (an undo step) must carry the typing.
   */
  private liveCaption(): unknown {
    const typed = this.captionEl?.textContent;

    return typed !== undefined && typed !== (this.data.caption ?? '') ? typed : this.data.caption;
  }

  public render(): HTMLElement {
    const root = document.createElement('div');
    root.setAttribute('data-blok-tool', 'image');
    this.root = root;
    this.renderState();
    return root;
  }

  public save(_block?: HTMLElement): ImageData {
    const out: ImageData = { url: this.data.url };
    // Collab keeps `caption`/`alt` as a Y.Text for character-level merging. A
    // non-string here would fall through to a whole-key set that replaces that
    // Y.Text for good, so an out-of-contract value is dropped, not coerced.
    const caption = this.liveCaption();
    if (typeof caption === 'string') out.caption = caption;
    if (this.data.width !== undefined) out.width = this.data.width;
    if (this.data.alignment !== undefined) out.alignment = this.data.alignment;
    if (typeof this.data.alt === 'string') out.alt = this.data.alt;
    if (this.data.fileName !== undefined) out.fileName = this.data.fileName;
    const variants = readVariants(this.data.variants, this.data.url);
    if (variants !== undefined) out.variants = variants;
    if (this.data.size !== undefined) out.size = this.data.size;
    if (this.data.frame !== undefined) out.frame = this.data.frame;
    if (this.data.rounded !== undefined) out.rounded = this.data.rounded;
    if (this.data.captionVisible !== undefined) out.captionVisible = this.data.captionVisible;
    if (this.data.naturalWidth !== undefined) out.naturalWidth = this.data.naturalWidth;
    if (this.data.naturalHeight !== undefined) out.naturalHeight = this.data.naturalHeight;
    if (this.data.fullWidth === true) out.fullWidth = true;
    if (this.data.fullWidth === true && this.data.fullWidthHeight !== undefined) out.fullWidthHeight = this.data.fullWidthHeight;
    if (this.data.crop !== undefined) {
      const { x, y, w, h, shape } = this.data.crop;
      const isFull = x === 0 && y === 0 && w === 100 && h === 100;
      const isShaped = shape === 'circle' || shape === 'ellipse';
      if (!isFull || isShaped) {
        out.crop = isShaped ? { x, y, w, h, shape } : { x, y, w, h };
      }
    }
    const { filter, strength, adjust } = readAdjust(this.data);
    Object.assign(out, geometryFields(readGeometry(this.data)), adjustFields(filter, adjust, strength), markupFields(readMarkup(this.data.markup)));
    return out;
  }

  public validate(data: ImageData): boolean {
    return typeof data.url === 'string' && data.url.length > 0;
  }

  /** The image and its caption, without the buttons drawn over it. */
  public static clipboardHtml(data: ImageData): string | null {
    return imageClipboardHtml(data.url, data);
  }

  /** The menu's first group, in Notion's order; Blok's other rows go under More options (RULES M7). */
  public static get blockMenu(): { rows: string[] } {
    return { rows: ['image-replace', 'image-download', 'image-caption', 'image-alignment'] };
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconImage20,
      titleKey: 'image',
      searchTerms: ['image', 'img', 'picture', 'photo', 'media'],
      section: 'media',
      preview: { render: renderImagePreview, descriptionKey: 'toolbox.preview.image' },
    };
  }

  /**
   * Plain text and bare URLs: an HTML parse would cut text at `<` and turn `&` into `&amp;`.
   */
  public static get sanitize(): SanitizerConfig {
    return imageSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get frameRadius(): string {
    return 'var(--blok-radius-block)';
  }

  public static get assetKind(): AssetKind {
    return 'image';
  }

  public static get pasteConfig(): PasteConfig {
    return {
      patterns: { image: URL_PATTERN },
      tags: [{ img: { src: true, alt: true, [BLOK_HOSTED_IMAGE_ATTR]: true } }],
      files: { mimeTypes: ['image/*'] },
    };
  }

  public onPaste(event: PasteEvent): void {
    const sources = this.config.sources;
    if (event.type === 'pattern') {
      if (sources === 'upload') return;
      const detail = (event as PatternPasteEvent).detail;
      const upload = this.uploader.decidePastedUrl(detail.data, { source: 'url', copiedFromBlok: false });
      if (upload !== undefined) {
        this.startUrl(detail.data, upload);
      } else if (this.shouldConvertGifUrl(detail.data)) {
        this.startUrl(detail.data);
      } else {
        this.applyResult({ url: detail.data });
      }
      return;
    }
    if (event.type === 'tag') {
      if (sources === 'upload') return;
      const node = (event as HTMLPasteEvent).detail.data;
      const src = node?.getAttribute?.('src') ?? '';
      if (!src) return;
      // `alt` must stay whitelisted in pasteConfig, or the sanitizer strips it first.
      const alt = node.getAttribute('alt')?.trim() ?? '';
      if (alt !== '') this.data.alt = alt;
      const copiedFromBlok = node.hasAttribute(BLOK_HOSTED_IMAGE_ATTR);
      // The host decides when it can. Any page can forge the mark, so it is only a hint then.
      const upload = this.uploader.decidePastedUrl(src, { source: 'html', copiedFromBlok });
      if (upload !== undefined) {
        this.startUrl(src, upload);
      } else if (copiedFromBlok && !isDataUrl(src) && isSafeImageUrl(src)) {
        // Like a paste of Blok's own clipboard: the url is kept as it is. Any page
        // can forge the mark, so it keeps only what Blok's copy can write: http(s)
        // or a relative path. Everything else, data: too, goes through the checks.
        this.applyResult({ url: src });
      } else {
        this.startUrl(src);
      }
      return;
    }
    if (event.type === 'file') {
      if (sources === 'url') return;
      const detail = (event as FilePasteEvent).detail;
      this.startUpload(detail.file);
    }
  }

  private reportProgress = (percent: number): void => {
    this.uploadingEl?.setProgress(percent);
    this.sendProgress?.(percent);
  };

  private startUpload(file: File): void {
    this.uploadTries = 1;
    const before = this.writePickedFile(file);

    if (this.shouldConvertGif(file.type)) {
      void this.convertGifToVideoBlock(file).then((handled) => {
        if (!handled) this.uploadImageFile(file, before);
      });
      return;
    }
    this.uploadImageFile(file, before);
  }

  /**
   * Choosing the file is the edit, so what the upload produces can join its undo step.
   * @param file - the picked file
   * @returns `data.fileName` before it
   */
  private writePickedFile(file: File): string | undefined {
    const before = this.data.fileName;

    this.data = { ...this.data, fileName: file.name };
    this.block.dispatchChange();

    return before;
  }

  private uploadImageFile(file: File, before: string | undefined): void {
    const source = { kind: 'file', file } as const;

    this.conversionJob++;
    this.converting = false;
    this.lastFileName = file.name;
    this.lastSource = source;
    this.state = 'LOADING';
    this.errorMessage = null;
    this.brokenImage = false;
    this.renderState();
    this.uploadFile(source, before);
  }

  /**
   * @param source - the job
   * @param before - `data.fileName` before the file was picked
   */
  private uploadFile(source: { kind: 'file'; file: File }, before: string | undefined): void {
    const fromUrl = this.data.url;

    void this.uploader
      .handleFile(source.file, { onProgress: this.reportProgress })
      .then((result) => this.applyUpload(result, source, fromUrl))
      .catch((err) => this.applyPickError(err, source, before));
  }

  /**
   * A failed upload of a file the user picked. The file name is put back to
   * `before` as derived data, so the pick nets to nothing and leaves no undo step.
   * @param err - why the upload failed
   * @param source - the job, still `lastSource` unless cancelled or replaced
   * @param before - `data.fileName` before the file was picked
   */
  private applyPickError(err: unknown, source: { kind: 'file'; file: File }, before: string | undefined): void {
    if (this.detached) {
      putBackOnRebuiltBlock(this.api, this.block, { fileName: before }, { fileName: source.file.name }, ['fileName']);

      return;
    }
    if (this.lastSource !== source) return;
    this.applyError(err, { file: source.file }, this.data.url);
    if (this.data.fileName !== source.file.name) return;
    this.data = { ...this.data, fileName: before };
    this.block.dispatchChange({ derived: true, from: ['fileName'] });
  }

  private shouldConvertGif(mimeType: string): boolean {
    return this.config.convertGifToVideo !== false && mimeType === 'image/gif' && this.isVideoToolRegistered();
  }

  /**
   * Conversion targets the 'video' block type; without a registered video tool
   * the insert would throw ToolNotFoundError, so keep the GIF as an image.
   */
  private isVideoToolRegistered(): boolean {
    return this.api.tools.getBlockTools().some((tool) => tool.name === 'video');
  }

  /**
   * Try to convert a GIF to a looping WebM video block. Returns true when the
   * block was swapped or the user cancelled; false means the caller should keep the GIF (image).
   */
  private async convertGifToVideoBlock(file: File): Promise<boolean> {
    const job = ++this.conversionJob;

    this.converting = true;
    this.state = 'LOADING';
    this.errorMessage = null;
    this.brokenImage = false;
    this.lastFileName = file.name;
    this.renderState();
    try {
      const blob = await convertGifToWebm(await file.arrayBuffer(), { onProgress: this.reportProgress });
      if (this.conversionGone(job)) return true;
      if (!blob) { this.converting = false; return false; }
      const webm = new File([blob], file.name.replace(/\.gif$/i, '.webm'), { type: 'video/webm' });
      const url = await this.uploadConverted(webm);
      if (this.conversionGone(job)) return true;
      if (url === null) { this.converting = false; return false; }
      this.converting = false;
      return this.swapToVideoBlock(url, webm.name, ['fileName']);
    } catch {
      if (this.conversionGone(job)) return true;
      this.converting = false;
      return false;
    }
  }

  /**
   * @param job - the conversion's number
   * @returns true when the user cancelled it, a newer image replaced it, or its block was deleted
   */
  private conversionGone(job: number): boolean {
    return this.conversionJob !== job || (this.detached && !isStillInDocument(this.api, this.block.id));
  }

  private async uploadConverted(file: File): Promise<string | null> {
    const upload = resolveConvertedUploader(this.api, this.config);
    if (upload) {
      const res = await upload(file, { onProgress: this.reportProgress });
      return res.url;
    }
    return createSafeObjectUrl(file);
  }

  /**
   * @param url - the uploaded WebM
   * @param fileName - its file name
   * @param from - the keys the user's pick or link wrote: the swap joins that edit's undo step
   */
  private swapToVideoBlock(url: string, fileName: string, from: readonly string[]): boolean {
    const index = this.api.blocks.getBlockIndex(this.block.id);
    if (index === undefined) return false;
    writeDerived(this.api, this.block.id, from, () => {
      this.api.blocks.insert(
        'video',
        // Plays like the GIF it replaced: on its own, on loop, with no player chrome.
        { url, autoplay: true, loop: true, hideControls: true, mimeType: 'video/webm', fileName },
        {}, index, false, true,
      );
    });
    return true;
  }

  /**
   * @param url - the link
   * @param upload - the host's answer for a pasted link; false keeps it as it is
   */
  private startUrl(url: string, upload?: Promise<boolean>): void {
    this.uploadTries = 1;
    const before = this.writeEnteredUrl(url);

    if (this.shouldConvertGifUrl(url)) {
      void this.convertGifUrlToVideoBlock(url, upload).then((handled) => {
        if (!handled) this.loadImageUrl(url, before, upload);
      });
      return;
    }
    this.loadImageUrl(url, before, upload);
  }

  /**
   * Entering the link is the edit, so what the upload produces can join its undo step.
   * @param url - the link
   * @returns `data.url` before it
   */
  private writeEnteredUrl(url: string): string {
    const before = this.data.url;

    this.variantsBeforeLink = this.data.variants;
    this.data = { ...this.data, url, variants: undefined };
    this.block.dispatchChange();

    return before;
  }

  private loadImageUrl(url: string, before: string, upload?: Promise<boolean>): void {
    const source: UrlSource = { kind: 'url', url, upload };

    this.conversionJob++;
    this.converting = false;
    this.lastFileName = null;
    this.lastSource = source;
    this.state = 'LOADING';
    this.errorMessage = null;
    this.brokenImage = false;
    this.renderState();
    this.uploadUrl(source, before);
  }

  /**
   * @param source - the job
   * @param before - `data.url` before the link was entered
   */
  private uploadUrl(source: UrlSource, before: string): void {
    void this.uploader
      .handleUrl(source.url, { onProgress: this.reportProgress, upload: source.upload })
      .then((result) => this.applyUrlUpload(result, source))
      .catch((err) => this.applyUrlError(err, source, before));
  }

  /**
   * A failed upload of a link the user entered. The link is put back to
   * `before` as derived data, so its edit nets to nothing and leaves no undo step.
   * @param err - why the upload failed
   * @param source - the job, still `lastSource` unless cancelled or replaced
   * @param before - `data.url` before the link was entered
   */
  private applyUrlError(err: unknown, source: { kind: 'url'; url: string }, before: string): void {
    if (this.detached) {
      putBackOnRebuiltBlock(this.api, this.block, { url: before, variants: this.variantsBeforeLink }, { url: source.url }, ['url']);

      return;
    }
    if (this.lastSource !== source) return;
    this.applyError(err, { url: source.url }, before);
    if (this.data.url !== source.url) return;
    this.data = { ...this.data, url: before, variants: this.variantsBeforeLink };
    this.block.dispatchChange({ derived: true, from: ['url'] });
  }

  private shouldConvertGifUrl(url: string): boolean {
    return this.config.convertGifToVideo !== false && /\.gif(\?|#|$)/i.test(url) && this.isVideoToolRegistered();
  }

  /** Like {@link convertGifToVideoBlock}, for a link. */
  private async convertGifUrlToVideoBlock(url: string, upload?: Promise<boolean>): Promise<boolean> {
    const job = ++this.conversionJob;
    // The video is a new upload, so a link the host keeps is not converted.
    if (upload !== undefined && !(await upload)) return this.conversionGone(job);
    const bytes = await this.fetchGifBytes(url);
    if (this.conversionGone(job)) return true;
    if (!bytes) return false;
    this.converting = true;
    this.state = 'LOADING';
    this.errorMessage = null;
    this.renderState();
    try {
      const blob = await convertGifToWebm(bytes, { onProgress: this.reportProgress });
      if (this.conversionGone(job)) return true;
      if (!blob) { this.converting = false; return false; }
      const webm = new File([blob], 'animation.webm', { type: 'video/webm' });
      const uploadedUrl = await this.uploadConverted(webm);
      if (this.conversionGone(job)) return true;
      if (uploadedUrl === null) { this.converting = false; return false; }
      this.converting = false;
      return this.swapToVideoBlock(uploadedUrl, webm.name, ['url']);
    } catch {
      if (this.conversionGone(job)) return true;
      this.converting = false;
      return false;
    }
  }

  private async fetchGifBytes(url: string): Promise<ArrayBuffer | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return await res.arrayBuffer();
    } catch {
      return null; // CORS / network → keep the GIF as an image URL
    }
  }

  private retryLastSource(): void {
    const source = this.lastSource;
    if (!source) {
      this.transitionToEmpty();
      return;
    }
    // The toast's Retry can fire while the card is already sending.
    if (this.retrying) return;
    this.retrying = true;
    this.syncRetryingAttribute();
    this.uploadTries++;
    const card = this.root?.querySelector<HTMLElement>('[data-role="error-state"]');
    if (card) {
      this.sendProgress = startSending(card, this.api.i18n);
      this.sendStartedAt = performance.now();
    }
    // A failed pick or link was put back, so the retry makes that edit again.
    if (source.kind === 'file') {
      this.uploadFile(source, this.writePickedFile(source.file));
      return;
    }
    this.uploadUrl(source, this.writeEnteredUrl(source.url));
  }

  private applyResult(result: UploadResult): void {
    this.conversionJob++;
    if (this.detached) {
      deliverToRebuiltBlock(this.api, this.block, 'Image', this.resultDelta(result));

      return;
    }
    this.showResult(result);
    this.block.dispatchChange();
  }

  /**
   * A finished file upload. It lands only while the block still shows the
   * pick that started it, and as derived data: the edit was the pick.
   * @param result - what the uploader returned
   * @param source - the job, still `lastSource` unless cancelled or replaced
   * @param fromUrl - `data.url` when the job started
   */
  private applyUpload(result: UploadResult, source: { kind: 'file'; file: File }, fromUrl: string): void {
    if (this.detached) {
      deliverToRebuiltBlock(this.api, this.block, 'Image', this.resultDelta(result), { url: fromUrl, fileName: source.file.name }, ['fileName']);

      return;
    }
    if (this.lastSource !== source || this.data.url !== fromUrl) return;
    this.fitOnLoad = true;
    this.showResult(result);
    this.block.dispatchChange({ derived: true, from: ['fileName'] });
  }

  /**
   * A finished upload of a link the user entered. Like {@link applyUpload},
   * but the edit was the link.
   * @param result - what the uploader returned
   * @param source - the job, still `lastSource` unless cancelled or replaced
   */
  private applyUrlUpload(result: UploadResult, source: { kind: 'url'; url: string }): void {
    if (this.detached) {
      deliverToRebuiltBlock(this.api, this.block, 'Image', this.resultDelta(result), { url: source.url }, ['url']);

      return;
    }
    if (this.lastSource !== source || this.data.url !== source.url) return;
    this.showResult(result);
    this.block.dispatchChange({ derived: true, from: ['url'] });
  }

  private resultDelta(result: UploadResult): Partial<ImageData> {
    // Always set, so a plain result clears the previous image's variants.
    const delta: Partial<ImageData> = { url: result.url, variants: result.variants };

    if (result.fileName !== undefined) delta.fileName = result.fileName;

    return delta;
  }

  private showResult(result: UploadResult): void {
    this.landFrom = this.root?.querySelector('[data-sending="true"] .blok-image-error__icon')?.getBoundingClientRect() ?? null;
    this.endSend();
    this.data = { ...this.data, url: result.url, fileName: result.fileName ?? this.data.fileName, variants: result.variants };
    this.state = 'RENDERED';
    this.errorMessage = null;
    this.brokenImage = false;
    this.retrying = false;
    this.renderState();
  }

  /**
   * @param err - why the upload failed
   * @param source - what was being uploaded
   * @param restingUrl - `data.url` once the failed edit is put back
   */
  private applyError(err: unknown, source: { file?: File; url?: string }, restingUrl: string): void {
    if (this.holdForStage(() => this.applyError(err, source, restingUrl))) return;
    // Read before the render below replaces the sending card.
    if (this.resentFailure) this.drainFrom = this.fillReach();
    const own = err instanceof ImageError ? err : null;
    const outcome = resolveUploadError({
      tool: 'image',
      error: own,
      cause: err,
      message: uploadErrorMessage(own ?? { code: 'UPLOAD_FAILED' }, (key) => this.api.i18n.t(key), {
        tooLarge: 'tools.image.errorFileTooLarge',
        generic: 'tools.image.errorUploadFailed',
      }),
      source,
      onUploadError: this.config.onUploadError,
    });

    this.state = outcome.kind === 'message' ? 'ERROR' : 'EMPTY';
    this.errorMessage = outcome.kind === 'message' ? outcome.message : null;
    this.brokenImage = false;
    this.retrying = false;
    if (outcome.kind === 'message') {
      // Before rendering: the card shows this preview as the failed file's thumbnail.
      // The same file keeps its URL: a new one is decoded again and the tile blinks.
      if (source.file === undefined || source.file !== this.failurePreviewFile) {
        this.releaseFailurePreview();
        // No SVG thumbnail: an SVG blob opened in a tab runs as the host, and a
        // data: URL needs an async read this sync render path does not have.
        this.failurePreview = source.file === undefined || isSvgFile(source.file) ? null : createSafeObjectUrl(source.file);
        this.failurePreviewFile = source.file ?? null;
      }
    }
    this.renderState();
    if (outcome.kind === 'message') {
      this.keepFailure(restingUrl);
      this.reportUploadFailure(source.url);
    } else {
      this.dropKeptFailure();
      this.clearFailure();
    }
    if (!(err instanceof ImageError)) {
      console.error('[image] upload failed', err);
    }
  }

  private reportUploadFailure(url: string | undefined): void {
    this.api.media.reportFailure({
      blockId: this.block.id,
      tool: 'image',
      kind: 'upload',
      url,
      retry: () => this.retryLastSource(),
      ...(this.failurePreview === null ? {} : { preview: this.failurePreview }),
    });
  }

  /**
   * Holds a resend's failure until the send has been on stage for RESEND_STAGE_MS.
   * @param apply - shows the failure
   * @returns true when the failure was held
   */
  private holdForStage(apply: () => void): boolean {
    if (this.sendStartedAt === null) return false;
    const wait = RESEND_STAGE_MS - (performance.now() - this.sendStartedAt);
    this.endSend();
    this.resentFailure = true;
    if (wait <= 0) return false;
    this.heldFailure = setTimeout(() => {
      this.heldFailure = null;
      if (!this.detached && this.retrying) apply();
    }, wait);
    return true;
  }

  /** @returns how far (%) the sending card's fill reaches, 0 without one */
  private fillReach(): number {
    const card = this.root?.querySelector<HTMLElement>('[data-sending="true"]');
    const fill = card?.querySelector<HTMLElement>('.blok-image-error__fill');
    const width = card?.getBoundingClientRect().width ?? 0;

    return fill === undefined || fill === null || width === 0
      ? 0
      : Math.round((fill.getBoundingClientRect().width / width) * 100);
  }

  private endSend(): void {
    this.sendStartedAt = null;
    this.sendProgress = null;
  }

  /**
   * The picture a resend brought back opens out of the thumbnail's spot, then develops.
   * @param figure - the loaded picture
   */
  private landPicture(figure: HTMLElement): void {
    const from = this.landFrom;
    if (from === null) return;
    this.landFrom = null;
    figure.setAttribute('data-developing', 'true');
    figure.addEventListener('animationend', (event) => {
      if (event.animationName === 'blok-image-develop') figure.removeAttribute('data-developing');
    });
    const to = figure.getBoundingClientRect();
    if (prefersReducedMotion() || !canAnimate(figure) || from.width === 0 || to.width === 0) return;
    const top = Math.max(0, from.top - to.top);
    const left = Math.max(0, from.left - to.left);
    const right = Math.max(0, to.right - from.right);
    const bottom = Math.max(0, to.bottom - from.bottom);
    figure.animate(
      [
        { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round 8px)` },
        { clipPath: 'inset(0px 0px 0px 0px round 0px)' },
      ],
      { duration: 620, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
    );
  }

  private applyBrokenImage(): void {
    // A detached <img> keeps its reload chain; the deleted block must not report.
    if (this.detached || (this.state === 'ERROR' && this.brokenImage)) return;
    const wasMending = this.mending;
    this.mending = false;
    this.state = 'ERROR';
    this.brokenImage = true;
    this.errorMessage = this.api.i18n.t('tools.image.errorSourceOffline');
    this.renderState();
    if (wasMending) {
      const card = this.root?.querySelector<HTMLElement>('[data-role="error-state"]');
      card?.setAttribute('data-unmended', 'true');
      card?.addEventListener('animationend', (event) => {
        if (event.animationName === 'blok-image-unmend') card.removeAttribute('data-unmended');
      });
    }
    this.api.media.reportFailure({ blockId: this.block.id, tool: 'image', kind: 'load', url: this.data.url, retry: () => this.retryBrokenImage() });
  }

  private cacheNaturalDimensions(imgEl: HTMLImageElement): void {
    const w = imgEl.naturalWidth;
    const h = imgEl.naturalHeight;
    if (w <= 0 || h <= 0) return;
    if (this.data.naturalWidth === w && this.data.naturalHeight === h) return;
    this.data.naturalWidth = w;
    this.data.naturalHeight = h;
    this.block.dispatchChange({ derived: true, from: ['url'] });
  }

  /**
   * Notion saves an uploaded picture at its natural width, so a small one stays
   * small. Here the width is a percent of the column, kept in its 10–100 range.
   */
  private fitToNaturalWidth(imgEl: HTMLImageElement, figure: HTMLElement): void {
    if (!this.fitOnLoad) return;
    this.fitOnLoad = false;
    if (this.data.width !== undefined || this.data.size !== undefined || this.data.fullWidth === true) return;
    const column = figure.parentElement?.getBoundingClientRect().width ?? 0;
    if (column <= 0 || imgEl.naturalWidth <= 0 || imgEl.naturalWidth >= column) return;
    const percent = Math.max(MIN_WIDTH_PERCENT, Math.round((imgEl.naturalWidth / column) * 10000) / 100);

    this.data.width = percent;
    figure.style.setProperty('width', `${percent}%`);
    this.block.dispatchChange({ derived: true, from: ['url'] });
  }

  private applyLoadingDimensions(figure: HTMLElement, imgEl: HTMLImageElement, width: number, height: number): void {
    if (figure.getAttribute('data-loading') !== 'true') return;
    const oriented = orientedSize({ w: width, h: height }, readGeometry(this.data));

    figure.style.setProperty('aspect-ratio', `${oriented.w} / ${oriented.h}`);
    figure.style.setProperty('min-height', '0px');
    imgEl.style.setProperty('min-height', '0px');
  }

  private get maxReloadAttempts(): number {
    const configured = this.config.reloadAttempts;
    return typeof configured === 'number' && configured >= 0
      ? Math.floor(configured)
      : DEFAULT_RELOAD_ATTEMPTS;
  }

  private handleImgLoadFailure(imgEl: HTMLImageElement, figure: HTMLElement): void {
    if (this.reloadAttempts >= this.maxReloadAttempts) {
      figure.removeAttribute('data-loading');
      this.applyBrokenImage();
      return;
    }
    this.reloadAttempts++;
    figure.setAttribute('data-loading', 'true');
    const src = this.data.url;
    const cachedW = this.data.naturalWidth;
    const cachedH = this.data.naturalHeight;
    if (cachedW && cachedH) {
      this.applyLoadingDimensions(figure, imgEl, cachedW, cachedH);
    } else {
      void probeImageDimensions(src).then((dims) => {
        if (!dims) return;
        this.applyLoadingDimensions(figure, imgEl, dims.width, dims.height);
      });
    }
    imgEl.setAttribute('src', '');
    imgEl.setAttribute('src', src);
  }

  private clearFailure(options?: { recovered?: boolean }): void {
    this.releaseFailurePreview();
    this.api.media.clearFailure(this.block.id, options);
  }

  private releaseFailurePreview(): void {
    if (this.failurePreview !== null) {
      // A kept failure still needs it; dropping that failure frees it.
      if (keptFailures.get(this.api)?.get(this.block.id)?.preview !== this.failurePreview) URL.revokeObjectURL(this.failurePreview);
      this.failurePreview = null;
      this.failurePreviewFile = null;
    }
  }

  private retryBrokenImage(): void {
    this.mending = true;
    this.brokenImage = false;
    this.errorMessage = null;
    this.state = 'RENDERED';
    this.renderState();
  }

  public setReadOnly(state: boolean): void {
    this.readOnly = state;
    this.renderState();
  }

  /** Space on the selected image opens the viewer (RULES K3). */
  public onNavigationFullScreen(): boolean {
    if (this.state !== 'RENDERED' || this.data.url === '') {
      return false;
    }
    this.openFullscreen();

    return true;
  }

  /** Cmd+Enter on the selected image opens the viewer too (RULES K9). */
  public onNavigationActivate(): boolean {
    return this.onNavigationFullScreen();
  }

  public getToolbarAnchorElement(): HTMLElement | undefined {
    // While mending the figure and caption are hidden; without this the toolbar
    // falls back to the hidden caption and opens below the card.
    // The root is what the failed card resolves to, so the controls stay put.
    if (this.mending) return this.root ?? undefined;
    return this.root?.querySelector<HTMLElement>('.blok-image-inner') ?? undefined;
  }

  public getContentOffset(_hoveredElement: Element): { left: number; right: number } | undefined {
    const root = this.root;
    const figure = root?.querySelector<HTMLElement>('.blok-image-inner');
    if (!root || !figure || this.mending) return undefined;
    return figureInsets(root, figure);
  }

  public renderSettings(): MenuConfig {
    const i18n = this.api.i18n;
    const currentAlignment = this.shownAlignment();
    const captionVisible = this.captionShown();
    const alignments: { value: ImageAlignment; title: string; icon: string }[] = [
      { value: 'left',   title: i18n.t('tools.image.alignmentLeft'),   icon: IconAlignLeft20 },
      { value: 'center', title: i18n.t('tools.image.alignmentCenter'), icon: IconAlignCenter20 },
      { value: 'right',  title: i18n.t('tools.image.alignmentRight'),  icon: IconAlignRight20 },
    ];
    const iconAlignment = alignments.find((a) => a.value === currentAlignment)?.icon ?? alignments[1].icon;
    const iconCaption = IconCaption20;
    const iconReplace = IconReplace20;
    const iconEdit = IconSliders20;
    const iconFullscreen = IconExpandFullscreen20;
    const iconDownload = IconDownload20;
    return [
      {
        icon: iconAlignment,
        title: i18n.t('tools.image.alignment'),
        name: 'image-alignment',
        children: {
          width: menuWidthPx('image-alignment', i18n.getLocale?.()),
          items: alignments.map((a) => ({
            icon: a.icon,
            title: a.title,
            name: `image-alignment-${a.value}`,
            isActive: currentAlignment === a.value,
            closeOnActivate: true,
            onActivate: (): void => this.setAlignment(a.value),
          })),
        },
      },
      {
        icon: iconCaption,
        title: i18n.t('tools.image.caption'),
        name: 'image-caption',
        isActive: captionVisible,
        closeOnActivate: true,
        onActivate: (): void => this.toggleCaption(),
      },
      {
        icon: iconReplace,
        title: i18n.t('tools.image.replace'),
        name: 'image-replace',
        closeOnActivate: true,
        onActivate: (): void => this.transitionToEmpty(),
      },
      {
        icon: iconEdit,
        title: i18n.t('tools.image.crop'),
        name: 'image-crop',
        closeOnActivate: true,
        onActivate: (): void => this.enterCrop(),
      },
      {
        icon: iconFullscreen,
        title: i18n.t('tools.image.viewFullscreen'),
        name: 'image-fullscreen',
        closeOnActivate: true,
        onActivate: (): void => this.openFullscreen(),
      },
      {
        icon: iconDownload,
        title: i18n.t('tools.image.downloadOriginal'),
        name: 'image-download',
        closeOnActivate: true,
        onActivate: (): void => this.download(),
      },
      {
        icon: IconCopy20,
        title: i18n.t('tools.image.copyUrl'),
        name: 'image-copy-url',
        closeOnActivate: true,
        onActivate: (): void => this.copyUrl(),
      },
    ];
  }

  private openFullscreen(): void {
    const figure = this.root?.querySelector<HTMLElement>('.blok-image-inner');
    const origin = figure?.querySelector<HTMLElement>('.blok-image-crop')
      ?? figure?.querySelector<HTMLElement>('img')
      ?? undefined;
    openLightbox({
      url: this.data.url,
      alt: this.data.alt,
      fileName: this.data.fileName,
      crop: this.data.crop,
      ...pickEdits(this.data),
      origin,
      i18n: this.api.i18n,
      filters: this.filters,
      navigation: this.collectNavigation(),
    });
  }

  private collectNavigation(): { items: Array<{ url: string; alt?: string; fileName?: string; crop?: ImageCrop; origin?: HTMLElement } & ImageEdits>; startIndex: number } | undefined {
    const blocksApi = (this.api as API & { blocks?: { getBlocksCount(): number; getBlockByIndex(i: number): BlockAPI | undefined } }).blocks;
    if (!blocksApi?.getBlocksCount || !blocksApi.getBlockByIndex) return undefined;
    const count = blocksApi.getBlocksCount();
    type Collected = { blockId: string; item: { url: string; alt?: string; fileName?: string; crop?: ImageCrop; origin?: HTMLElement } & ImageEdits };
    const collected: Collected[] = Array.from({ length: count }, (_, i) => blocksApi.getBlockByIndex(i))
      .filter((b): b is BlockAPI => b !== undefined && b.name === 'image')
      .map((b): Collected | null => {
        const toolRoot = b.holder?.querySelector<HTMLElement>('[data-blok-tool="image"]');
        if (toolRoot?.getAttribute('data-state') === 'error') return null;
        const img = b.holder?.querySelector<HTMLImageElement>('.blok-image-inner img');
        if (img && img.complete && img.naturalWidth === 0) return null;
        // FLIP origin for this thumbnail: the crop wrapper when cropped, else the img.
        const origin = b.holder?.querySelector<HTMLElement>('.blok-image-crop') ?? img ?? undefined;
        const preserved = b.preservedData as Partial<ImageData> | undefined;
        const preservedUrl = typeof preserved?.url === 'string' ? preserved.url : '';
        const edits = preserved ? pickEdits(preserved) : {};
        if (preservedUrl) {
          return { blockId: b.id, item: { url: preservedUrl, alt: preserved?.alt, fileName: preserved?.fileName, crop: preserved?.crop, ...edits, origin } };
        }
        const src = img?.getAttribute('src') ?? '';
        if (!src) return null;
        const alt = img?.getAttribute('alt') ?? undefined;
        return { blockId: b.id, item: { url: src, alt, fileName: preserved?.fileName, crop: preserved?.crop, ...edits, origin } };
      })
      .filter((entry): entry is Collected => entry !== null);
    if (collected.length < 2) return undefined;
    const foundIndex = collected.findIndex((c) => c.blockId === this.block.id);
    const startIndex = foundIndex === -1 ? 0 : foundIndex;
    return { items: collected.map((c) => c.item), startIndex };
  }

  private enterCrop(): void {
    if (this.cropDetach) return;
    this.closeAlignmentPopover();
    const editor = imageEditor.loaded;

    if (editor === null) {
      this.waitForEditor();

      return;
    }
    this.cropDetach = editor.openDarkroom({
      url: this.data.url,
      alt: this.data.alt,
      initial: this.data.crop,
      initialGeometry: readGeometry(this.data),
      initialFilter: readAdjust(this.data).filter,
      initialStrength: readAdjust(this.data).strength,
      initialAdjust: readAdjust(this.data).adjust,
      filters: this.filters,
      initialMarkup: readMarkup(this.data.markup),
      onApply: (result) => this.applyCrop(result),
      onCancel: () => this.cancelCrop(),
      i18n: this.api.i18n,
      sourceEl: this.cropVisual(),
      getTargetEl: () => this.cropVisual(),
    });
  }

  /** Opens the editor once it is in, unless the block went away or turned read-only meanwhile. */
  private waitForEditor(): void {
    const wait = (): void => undefined;

    this.editorWait = wait;
    this.cropDetach = wait;
    imageEditor.load().then(() => {
      if (this.stopWaiting(wait) && !this.readOnly) {
        this.enterCrop();
      }
    }, (error: unknown) => {
      if (this.stopWaiting(wait)) {
        log('The image editor did not load. The next click tries again.', 'warn', error);
      }
    });
  }

  /** False when that wait was called off before. */
  private stopWaiting(wait: (() => void) | null = this.editorWait): boolean {
    if (wait === null || this.cropDetach !== wait) {
      return false;
    }
    this.cropDetach = null;
    this.editorWait = null;

    return true;
  }

  /** The box the reader sees: the crop wrapper when cropped, else the image. */
  private cropVisual(): HTMLElement | null {
    return this.root?.querySelector<HTMLElement>('[data-role="image-crop"]')
      ?? this.root?.querySelector<HTMLElement>('[data-role="image-figure"] img')
      ?? null;
  }

  private applyCrop({ crop: rect, geometry, filter, strength, adjust, markup }: DarkroomResult): void {
    this.cropDetach = null;
    const prevCrop = this.data.crop;
    const prevGeometry = readGeometry(this.data);
    // Keep the figure's rendered HEIGHT roughly stable across aspect changes
    // so a newly-tall crop doesn't balloon into a vertical tower (and a newly-
    // wide crop doesn't stretch sideways). Only rescale when the user has an
    // explicit width set; otherwise CSS size presets still rule.
    if (this.data.width !== undefined) {
      const n = this.naturalSize();

      // Without the natural size a quarter turn's aspect is unknown; the percent rule is the best guess.
      this.data.width = n
        ? widthForAspectChange(this.data.width, prevCrop, rect, orientedSize(n, prevGeometry), orientedSize(n, geometry))
        : widthForAspectChange(this.data.width, prevCrop, rect);
    }
    if (rect === null) {
      delete this.data.crop;
    } else {
      this.data.crop = rect;
    }
    // Assign alone never removes a field that went back to its default.
    delete this.data.rotation;
    delete this.data.flipX;
    delete this.data.straighten;
    delete this.data.filter;
    delete this.data.filterStrength;
    delete this.data.adjust;
    delete this.data.markup;
    Object.assign(this.data, geometryFields(geometry), adjustFields(filter, adjust, strength), markupFields(readMarkup(markup)));
    this.block.dispatchChange();
    this.renderState();
  }

  private naturalSize(): { w: number; h: number } | null {
    const cached = naturalOf(this.data);

    if (cached) return cached;
    const img = this.root?.querySelector<HTMLImageElement>('[data-role="image-figure"] img');

    return img && img.naturalWidth > 0 && img.naturalHeight > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null;
  }

  private cancelCrop(): void {
    this.cropDetach = null;
  }

  private detachCrop(): void {
    this.cropDetach?.();
    this.cropDetach = null;
  }

  private closeAlignmentPopover(): void {
    if (!this.root) return;
    const popover = this.root.querySelector<HTMLElement>(
      '[data-role="align-popover"]:not([hidden])'
    );
    if (!popover) return;
    popover.hidden = true;
    popover.removeAttribute('data-blok-popover-opened');
    this.root.removeAttribute('data-align-open');
    this.root
      .querySelector<HTMLElement>('[data-action="align-trigger"]')
      ?.setAttribute('aria-expanded', 'false');
  }

  public removed(): void {
    this.detached = true;
    if (this.heldFailure !== null) clearTimeout(this.heldFailure);
    this.clearFailure();
    this.detachResize();
    this.detachCrop();
    this.altPopoverDetach?.();
    this.altPopoverDetach = null;
    // A local blob: url is never revoked here: undo can bring the block back.
    // A rebuilt block (undo, redo) still has this id once the replace settles; a deleted one does not.
    queueMicrotask(() => {
      if (!isStillInDocument(this.api, this.block.id)) this.freeKeptPreview();
    });
  }

  /** Editor teardown: `removed()` only runs when the block is deleted, not on `editor.destroy()`. */
  public destroy(): void {
    if (!this.detached) {
      this.releaseFailurePreview();
      this.freeKeptPreview();
    }
    this.stopWaiting();
    this.detachResize();
    this.altPopoverDetach?.();
    this.altPopoverDetach = null;
  }

  private detachResize(): void {
    while (this.resizeDetach.length > 0) {
      const detach = this.resizeDetach.pop();
      if (detach) detach();
    }
    this.overlayResizeObserver?.disconnect();
    this.overlayResizeObserver = null;
    this.slotObserver?.disconnect();
    this.slotObserver = null;
  }

  /**
   * Notion gives every block on a page a slot as tall as the block, rounded up to a
   * whole pixel. Only a picture has a fractional height, so up to 1px shows under it.
   * The rest is kept in a variable; block-gaps.css applies it on the page only.
   */
  private observeSlot(root: HTMLElement): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.slotObserver = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0;
      // Notion sizes the slot to the picture alone, so a shown caption always outgrows it.
      const captioned = (root.querySelector('.blok-image-caption-row')?.getClientRects().length ?? 0) > 0;
      const rest = captioned ? 0 : Math.round((Math.ceil(height - 0.001) - height) * 1000) / 1000;

      root.style.setProperty('--_blok-image-slot', `${Math.max(rest, 0)}px`);
    });
    this.slotObserver.observe(root);
  }

  private syncRootAttributes(): void {
    if (!this.root) return;
    const r = this.root;
    r.setAttribute('data-state', this.state.toLowerCase());
    r.setAttribute('data-size', this.data.size ?? 'full');
    r.setAttribute('data-align', this.data.alignment ?? 'center');
    r.toggleAttribute('data-align-default', this.data.alignment === undefined);
    r.setAttribute('data-frame', this.data.frame ?? 'none');
    r.setAttribute('data-rounded', this.data.rounded === false ? 'off' : 'on');
    r.setAttribute(
      'data-caption',
      this.data.captionVisible === false ? 'off' : 'on'
    );
    r.setAttribute('data-alt', this.data.alt ? 'set' : 'none');
    r.setAttribute('data-selected', 'false');
    r.removeAttribute('data-align-open');
    if (this.mending) {
      r.setAttribute('data-mending', 'true');
    } else {
      r.removeAttribute('data-mending');
    }
    this.syncRetryingAttribute();
  }

  private syncRetryingAttribute(): void {
    if (!this.root) return;
    if (this.retrying) {
      this.root.setAttribute('data-retrying', 'true');
    } else {
      this.root.removeAttribute('data-retrying');
    }
  }

  private renderState(): void {
    this.paintState();
    // The picture or card keeps its own press; only the room beside it selects the block.
    for (const part of Array.from(this.root?.children ?? [])) part.setAttribute(DATA_ATTR.ownClick, '');
  }

  private paintState(): void {
    if (!this.root) return;
    this.detachResize();
    this.root.replaceChildren();
    hugPlate(this.root, null);
    // Any other state (replace, a new upload…) ends the retry; left on, its
    // CSS would hide that state's DOM.
    if (this.state !== 'RENDERED') this.mending = false;
    this.syncRootAttributes();

    if (this.state === 'EMPTY') {
      this.renderEmpty();
      return;
    }
    if (this.state === 'LOADING') {
      this.renderLoading();
      return;
    }
    if (this.state === 'ERROR') {
      this.renderError();
      return;
    }

    this.renderRendered();
    hugPlate(this.root, this.root.querySelector<HTMLElement>(':scope > .blok-image-inner'));
  }

  private renderEmpty(): void {
    if (!this.root) return;
    const el = renderEmptyState({
      onFile: (file) => this.startUpload(file),
      onUrl: (url) => this.startUrl(url),
      acceptTypes: this.config.types,
      maxSize: pickDisplayMaxSize(this.config.maxSize),
      sources: this.config.sources,
      i18n: this.api.i18n,
    });
    this.emptyStateEl = el;
    this.root.appendChild(el);
  }

  private renderLoading(): void {
    if (!this.root) return;
    const convertingLabel = this.converting
      ? this.api.i18n.t('tools.image.converting')
      : undefined;
    const urlUploadLabel = !this.converting && this.lastFileName === null
      ? this.api.i18n.t('tools.image.uploading')
      : undefined;
    const statusLabel = convertingLabel ?? urlUploadLabel;
    const el = renderUploadingState({
      fileName: this.lastFileName,
      onCancel: () => this.transitionToEmpty(),
      preview: 'image',
      i18n: this.api.i18n,
      ...(statusLabel !== undefined ? { statusLabel } : {}),
    });
    this.uploadingEl = el;
    this.root.appendChild(el);
  }

  private renderError(): void {
    if (!this.root) return;
    this.root.appendChild(this.buildErrorCard(this.brokenImage, false));
  }

  private buildErrorCard(isBroken: boolean, mending: boolean): HTMLElement {
    return renderErrorState({
      mending,
      variant: isBroken ? 'broken' : 'upload',
      title: isBroken
        ? this.api.i18n.t('tools.image.errorImageFailedToLoad')
        : this.api.i18n.t('tools.image.errorUploadFailedTitle'),
      // Retry clears errorMessage, so the mending card names the cause itself.
      message: mending
        ? this.api.i18n.t('tools.image.errorSourceOffline')
        : this.errorMessage ?? undefined,
      onTryAgain: isBroken
        ? () => this.retryBrokenImage()
        : () => this.retryLastSource(),
      onSwap: this.readOnly ? undefined : () => this.transitionToEmpty(),
      i18n: this.api.i18n,
      ...(isBroken ? { frame: this.data } : { ...this.failedFile(), attempt: this.uploadTries, drainFrom: this.drainFrom, resent: this.takeResent() }),
    });
  }

  private takeResent(): boolean {
    const resent = this.resentFailure;
    this.resentFailure = false;
    return resent;
  }

  /** What the upload card names: the picked file, or the link that failed. */
  private failedFile(): { file?: { name: string; size?: number; preview?: string | null } } {
    const source = this.lastSource;

    if (source?.kind === 'file') {
      return { file: { name: source.file.name, size: source.file.size, preview: this.failurePreview } };
    }

    return source?.kind === 'url' ? { file: { name: source.url } } : {};
  }

  /** The reload worked: drop the card and let the picture develop in its place. */
  private endMending(figure: HTMLElement): void {
    if (!this.mending) return;
    this.mending = false;
    this.root?.removeAttribute('data-mending');
    this.root?.querySelector('[data-role="mend-state"]')?.remove();
    figure.setAttribute('data-developing', 'true');
    figure.addEventListener('animationend', (event) => {
      if (event.animationName === 'blok-image-develop') figure.removeAttribute('data-developing');
    });
  }

  private renderRendered(): void {
    if (!this.root) return;
    // The card goes first so the hidden figure below it takes no room.
    if (this.mending) this.root.appendChild(this.buildErrorCard(true, true));
    // A grid read from a different picture must not tone this one.
    if (pictureKey(this.data) !== this.toneKey) {
      this.toneGrid = null;
      this.toneKey = null;
      this.tones = {};
    }
    const figure = renderImage(this.data, this.filters);
    const natural = naturalOf(this.data);
    if (natural) {
      const oriented = orientedSize(natural, readGeometry(this.data));
      figure.style.setProperty('aspect-ratio', `${oriented.w} / ${oriented.h}`);
    }

    const imgEl = figure.querySelector('img');
    // FLIP origin: the visible element. With an active crop that's the crop wrapper
    // (img extends past it), otherwise the img itself.
    const originEl = figure.querySelector<HTMLElement>('.blok-image-crop') ?? imgEl ?? undefined;
    if (imgEl) {
      imgEl.style.cursor = 'zoom-in';
      // A press that moves drags the block (Notion); a click still opens the preview.
      imgEl.setAttribute(DATA_ATTR.dragSurface, '');
      imgEl.addEventListener('click', (event) => {
        // A Shift press is a block range pick (crossBlockSelection), not a zoom.
        if (event.shiftKey) {
          return;
        }
        openLightbox({ url: this.data.url, alt: this.data.alt, fileName: this.data.fileName, crop: this.data.crop, ...pickEdits(this.data), origin: originEl, pointerType: event instanceof PointerEvent ? event.pointerType : undefined, i18n: this.api.i18n, filters: this.filters, navigation: this.collectNavigation() });
      });
      this.reloadAttempts = 0;
      imgEl.addEventListener('error', () => this.handleImgLoadFailure(imgEl, figure));
      imgEl.addEventListener('load', () => {
        this.endMending(figure);
        this.landPicture(figure);
        this.clearFailure({ recovered: true });
        figure.removeAttribute('data-loading');
        syncMediaHeight(figure);
        figure.style.removeProperty('aspect-ratio');
        figure.style.removeProperty('min-height');
        imgEl.style.removeProperty('min-height');
        this.cacheNaturalDimensions(imgEl);
        this.fitToNaturalWidth(imgEl, figure);
        if (!this.readOnly) this.refreshTone(imgEl, figure);
      });
      if (imgEl.complete && imgEl.naturalWidth === 0) {
        this.applyBrokenImage();
        return;
      }
    }

    this.observeSlot(this.root);

    if (!this.readOnly) {
      const overlay = renderOverlay({
        state: {
          alignment: this.shownAlignment(),
          captionVisible: this.captionShown(),
          size: this.data.size ?? 'full',
        },
        onAlign: (next) => this.setAlignment(next),
        onSize: (next) => this.setSize(next),
        onReplace: () => this.transitionToEmpty(),
        onDelete: () => this.deleteBlock(),
        onDownload: () => this.download(),
        onFullscreen: () => openLightbox({ url: this.data.url, alt: this.data.alt, fileName: this.data.fileName, crop: this.data.crop, ...pickEdits(this.data), origin: originEl, i18n: this.api.i18n, filters: this.filters, navigation: this.collectNavigation() }),
        onCopyUrl: () => this.copyUrl(),
        onToggleCaption: () => this.toggleCaption(),
        onCrop: () => this.enterCrop(),
        i18n: this.api.i18n,
      });
      figure.appendChild(overlay);
      // A move in or out of a nested place changes the side with no re-render.
      const syncAlign = (): void => syncAlignCtrl(overlay, this.shownAlignment());

      figure.addEventListener('pointerenter', syncAlign);
      figure.addEventListener('focusin', syncAlign);

      const moreBtn = overlay.querySelector<HTMLButtonElement>('[data-action="more"]');
      moreBtn?.addEventListener('click', (event) => {
        event.stopPropagation();
        this.openBlockSettings(moreBtn);
      });

      this.observeOverlayWidth(figure, overlay);

      figure.appendChild(renderAltPill({
        alt: this.data.alt,
        onOpen: () => this.promptAlt(),
        isEditorOpen: () => this.altPopoverDetach !== null,
        i18n: this.api.i18n,
      }));
    }

    const placeholder = this.config.captionPlaceholder
      ?? tr(this.api.i18n, 'tools.image.captionPlaceholder');
    const captionRow = renderCaptionRow({
      caption: {
        value: this.data.caption ?? '',
        placeholder,
        readOnly: this.readOnly,
      },
      i18n: this.api.i18n,
    });
    const captionEl = captionRow.querySelector<HTMLElement>('.blok-image-caption');
    this.captionEl = captionEl;
    captionEl?.addEventListener('blur', () => {
      const next = captionEl.textContent ?? '';

      // As in Notion, a caption left empty closes. An emptied one may still hold a <br>.
      if (next === '') {
        captionEl.replaceChildren();
        captionRow.removeAttribute('data-caption-open');
      }
      // A caption never set reads '' here; that is not a change.
      if (next !== (this.data.caption ?? '')) {
        this.data.caption = next;
        this.block.dispatchChange();
      }
    });
    figure.appendChild(captionRow);
    this.root.appendChild(figure);

    if (!this.readOnly) {
      this.attachResizeHandles(figure);
      // Same picture re-rendered (caption, alignment…): no flash of theme colours before it loads.
      stampTones(figure, this.tones);
    }
  }

  private openBlockSettings(trigger?: HTMLElement): void {
    const toolbar = (this.api as unknown as {
      toolbar?: {
        toggleBlockSettings?: (
          state: boolean,
          trigger?: HTMLElement,
          options?: { placeLeftOfAnchor?: boolean }
        ) => void;
      };
    }).toolbar;
    if (!toolbar?.toggleBlockSettings) return;
    this.root?.setAttribute('data-settings-open', 'true');
    trigger?.setAttribute('aria-expanded', 'true');
    const onClosed = (): void => {
      this.root?.removeAttribute('data-settings-open');
      trigger?.setAttribute('aria-expanded', 'false');
      this.api.events.off('block-settings-closed', onClosed);
    };
    this.api.events.on('block-settings-closed', onClosed);
    toolbar.toggleBlockSettings(true, trigger, { placeLeftOfAnchor: false });
  }

  private observeOverlayWidth(figure: HTMLElement, overlay: HTMLElement): void {
    const img = figure.querySelector<HTMLImageElement>('img');
    const sync = (): void => {
      if (this.root && img && img.naturalWidth > 0) {
        const container = this.root.parentElement;
        const containerWidth = container?.clientWidth ?? figure.clientWidth;
        const oriented = orientedSize({ w: img.naturalWidth, h: img.naturalHeight }, readGeometry(this.data));

        applyAutoFull(this.root, { naturalWidth: oriented.w, naturalHeight: oriented.h }, containerWidth);
      }
      updateOverlayTier(overlay, figure.clientWidth, figure.clientHeight);
      syncMediaHeight(figure);
      // Tier and size change where each control sits over the picture.
      if (this.toneGrid) this.tones = applyTones(figure, this.toneGrid);
    };
    sync();
    if (img && !img.complete) {
      img.addEventListener('load', sync, { once: true });
    }
    if (typeof ResizeObserver === 'undefined') return;
    this.overlayResizeObserver = new ResizeObserver(sync);
    this.overlayResizeObserver.observe(figure);
  }

  private refreshTone(img: HTMLImageElement, figure: HTMLElement): void {
    const key = pictureKey(this.data);

    if (this.toneGrid && this.toneKey === key) {
      this.tones = applyTones(figure, this.toneGrid);

      return;
    }
    void sampleToneGrid(img, this.data, this.filters).then((grid) => {
      // A re-render replaced this figure while the copy loaded.
      if (!figure.isConnected) return;
      this.toneGrid = grid;
      this.toneKey = key;
      this.tones = applyTones(figure, grid);
    });
  }

  private attachResizeHandles(figure: HTMLElement): void {
    const container = figure.parentElement ?? figure;
    const root = this.root;
    const endDrag = (): void => this.root?.removeAttribute('data-resizing');
    const drag = { resized: false };
    const onUp = (event: PointerEvent): void => {
      endDrag();
      if (drag.resized) this.holdChrome(figure, event);
    };
    // The figure as it was before the drag, put back on Escape.
    const start = { width: '', margin: '', crop: '', fullWidth: false };
    const edges: ResizeEdge[] = ['left', 'right'];
    for (const edge of edges) {
      const handle = this.createResizeHandle(edge);
      figure.appendChild(handle);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', endDrag);
      const detach = attachResizeHandle({
        handle,
        figure,
        container,
        edge,
        alignment: () => this.shownAlignment(),
        // Resolved at drag start: only known once the image sits in a table cell.
        minWidthPx: () => resizeFloorPx(figure),
        // USER rule: a picture is never under 10% of its column.
        minPercent: MIN_WIDTH_PERCENT,
        bleedWidthPx: () => (root === null ? undefined : pageWidthPx(root)),
        ease: 'after-first-move',
        // Notion hides the + and drag handle while a picture is resized.
        onStart: () => {
          drag.resized = false;
          start.width = figure.style.getPropertyValue('width');
          start.margin = figure.style.getPropertyValue('margin');
          start.crop = figure.style.getPropertyValue('--blok-image-crop-height');
          start.fullWidth = figure.hasAttribute('data-full-width');
          this.api.toolbar.close();
          this.watchFullWidth();
        },
        onCancel: () => {
          drag.resized = false;
          endDrag();
          // An empty value removes the property. Only these three change during a drag (full-width.ts).
          figure.style.setProperty('width', start.width);
          figure.style.setProperty('margin', start.margin);
          figure.style.setProperty('--blok-image-crop-height', start.crop);
          figure.toggleAttribute('data-full-width', start.fullWidth);
        },
        onPreview: (percent, bleed, over) => {
          if (over > 0 && root !== null) {
            showOverColumn(figure, root, over, this.data.fullWidthHeight);
          } else {
            showFullWidth(figure, bleed, this.data.fullWidthHeight);
          }
          figure.style.setProperty('width', bleed || over > 0 ? '' : `${percent}%`);
          drag.resized = true;
          this.root?.setAttribute('data-resizing', 'true');
        },
        onCommit: (percent, bleed) => {
          endDrag();
          // A release short of the page width lands back in the column.
          showFullWidth(figure, bleed, this.data.fullWidthHeight);
          figure.style.setProperty('width', bleed ? '' : `${percent}%`);
          if (bleed) {
            this.data.fullWidth = true;
          } else {
            delete this.data.fullWidth;
            delete this.data.fullWidthHeight;
            this.data.width = percent;
          }
          this.block.dispatchChange();
        },
      });
      this.resizeDetach.push(detach);
    }
    if (this.data.fullWidth === true) {
      this.watchFullWidth();
    }
    this.attachHeightHandle(figure);
  }

  /**
   * As Notion: a side drag released off the picture leaves its toolbar and grips
   * shown, until the pointer has been on the picture and left it, or presses elsewhere.
   */
  private holdChrome(figure: HTMLElement, release: PointerEvent): void {
    const root = this.root;
    const box = figure.getBoundingClientRect();
    const onPicture = release.clientX >= box.left && release.clientX <= box.right
      && release.clientY >= box.top && release.clientY <= box.bottom;

    if (root === null || onPicture) return;
    const state = { visited: false };
    const within = (event: Event): boolean => event.target instanceof Node && figure.contains(event.target);
    const drop = (): void => {
      root.removeAttribute('data-chrome-held');
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', onPress, true);
    };
    const onMove = (event: Event): void => {
      if (within(event)) state.visited = true;
      else if (state.visited) drop();
    };
    const onPress = (event: Event): void => {
      if (!within(event)) drop();
    };

    root.setAttribute('data-chrome-held', '');
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerdown', onPress, true);
    this.resizeDetach.push(drop);
  }

  /** Keeps a full-width picture's reach current; started on the first drag or for saved full-width data. */
  private watchFullWidth(): void {
    if (this.fullWidthWatching || this.root === null) return;
    this.fullWidthWatching = true;
    const stop = watchFullWidth(this.root);
    this.resizeDetach.push(() => {
      stop();
      this.fullWidthWatching = false;
    });
  }

  /** Notion's bottom handle on a full-width picture: it sets the crop's height. */
  private attachHeightHandle(figure: HTMLElement): void {
    const handle = this.createResizeHandle('bottom');
    figure.appendChild(handle);
    const detach = attachHeightResizeHandle({
      handle,
      figure,
      minHeightPx: FULL_WIDTH_MIN_HEIGHT_PX,
      maxHeightPx: FULL_WIDTH_MAX_HEIGHT_PX,
      startHeight: () => this.data.fullWidthHeight ?? FULL_WIDTH_HEIGHT_PX,
      onStart: () => this.api.toolbar.close(),
      onPreview: (heightPx) => {
        figure.style.setProperty('--blok-image-crop-height', `${heightPx}px`);
      },
      onCancel: () => {
        figure.style.setProperty('--blok-image-crop-height', `${this.data.fullWidthHeight ?? FULL_WIDTH_HEIGHT_PX}px`);
      },
      onCommit: (heightPx) => {
        this.data.fullWidthHeight = heightPx;
        this.block.dispatchChange();
      },
    });
    this.resizeDetach.push(detach);
  }

  private createResizeHandle(edge: ResizeEdge | 'bottom'): HTMLElement {
    const handle = document.createElement('div');
    handle.setAttribute('data-role', 'resize-handle');
    handle.setAttribute('data-edge', edge);
    return handle;
  }

  /** The side the picture stands on. With none saved, CSS picks it by where the block is. */
  private shownAlignment(): ImageAlignment {
    if (this.data.alignment !== undefined) return this.data.alignment;
    if (this.root === null) return 'center';
    const style = getComputedStyle(this.root);

    if (style.getPropertyValue('--_blok-image-default-align').trim() !== 'start') return 'center';

    return style.direction === 'rtl' ? 'right' : 'left';
  }

  private setAlignment(next: ImageAlignment): void {
    if (this.data.alignment === next) return;
    const prevFigure = this.root?.querySelector<HTMLElement>('.blok-image-inner');
    const prevRect = prevFigure?.getBoundingClientRect();
    this.data.alignment = next;
    this.block.dispatchChange();
    this.renderState();
    if (!prevRect) return;
    const nextFigure = this.root?.querySelector<HTMLElement>('.blok-image-inner');
    if (!nextFigure) return;
    const nextRect = nextFigure.getBoundingClientRect();
    const dx = prevRect.left - nextRect.left;
    if (Math.abs(dx) < 0.5) return;
    nextFigure.style.transition = 'none';
    nextFigure.style.transform = `translateX(${dx}px)`;
    nextFigure.offsetWidth;
    nextFigure.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
    nextFigure.style.transform = 'translateX(0)';
    const cleanup = (): void => {
      nextFigure.style.transition = '';
      nextFigure.style.transform = '';
      nextFigure.removeEventListener('transitionend', cleanup);
    };
    nextFigure.addEventListener('transitionend', cleanup);
  }

  private setSize(next: ImageSize): void {
    if (this.data.size === next) return;
    this.data.size = next;
    this.block.dispatchChange();
    this.renderState();
  }

  public setFrame(next: ImageFrame): void {
    if (this.data.frame === next) return;
    this.data.frame = next;
    this.block.dispatchChange();
    this.renderState();
  }

  public setRounded(next: boolean): void {
    if (this.data.rounded === next) return;
    this.data.rounded = next;
    this.block.dispatchChange();
    this.renderState();
  }

  /** A caption shows when it is on and has text, or was opened to be written. */
  private captionShown(): boolean {
    return this.data.captionVisible !== false && (this.liveCaption() ?? '') !== '';
  }

  /**
   * As in Notion, an empty caption takes no room (image.css) until the button opens it.
   * A caption with text is hidden and shown again by the same button.
   */
  private toggleCaption(): void {
    const empty = (this.liveCaption() ?? '') === '';

    if (this.data.captionVisible === false || !empty) {
      this.data.captionVisible = this.data.captionVisible === false;
      this.block.dispatchChange();
      this.renderState();
    }
    if (empty && this.data.captionVisible !== false && this.captionEl !== null) {
      this.captionEl.closest('.blok-image-caption-row')?.setAttribute('data-caption-open', '');
      this.captionEl.focus();
    }
  }

  private transitionToEmpty(): void {
    const outgoing = this.root?.firstElementChild ?? null;
    this.data = { ...this.data, url: '', variants: undefined };
    this.state = 'EMPTY';
    this.errorMessage = null;
    this.brokenImage = false;
    this.lastSource = null;
    this.lastFileName = null;
    this.conversionJob++;
    this.converting = false;
    this.retrying = false;
    if (this.heldFailure !== null) clearTimeout(this.heldFailure);
    this.heldFailure = null;
    this.endSend();
    this.dropKeptFailure();
    this.clearFailure();
    this.swapToEmptyAnimated(outgoing);
    this.block.dispatchChange();
  }

  /**
   * Cross-fade the current content (rendered image / error / uploader) out,
   * then render the empty uploader and fade it in. Falls back to an instant
   * swap when motion is reduced or WAAPI is unavailable (e.g. jsdom), so the
   * end DOM state is identical regardless of animation support.
   */
  private swapToEmptyAnimated(outgoing: Element | null): void {
    const swapIn = (): void => {
      this.renderState();
      const incoming = this.emptyStateEl;
      if (canAnimate(incoming)) {
        incoming.animate(
          [
            { opacity: 0, transform: 'scale(0.97)' },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    };

    if (prefersReducedMotion() || !canAnimate(outgoing)) {
      swapIn();
      return;
    }

    const exit = outgoing.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(0.98)' },
      ],
      { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)' },
    );
    exit.onfinish = swapIn;
    exit.oncancel = swapIn;
  }

  private promptAlt(): void {
    if (this.altPopoverDetach || !this.root) return;
    const anchor = this.root.querySelector<HTMLElement>(
      '.blok-image-inner > [data-action="alt-edit"]'
    );
    if (!anchor) return;
    this.closeAlignmentPopover();
    anchor.setAttribute('aria-expanded', 'true');
    this.root.setAttribute('data-alt-open', 'true');
    this.altPopoverDetach = openAltPopover({
      anchor,
      frame: anchor.parentElement ?? undefined,
      value: this.data.alt ?? '',
      i18n: this.api.i18n,
      onSave: (next) => {
        this.altPopoverDetach = null;
        anchor.setAttribute('aria-expanded', 'false');
        this.root?.removeAttribute('data-alt-open');
        const trimmed = next.trim();
        const current = this.data.alt ?? '';
        if (trimmed === current) return;
        if (trimmed === '') delete this.data.alt;
        else this.data.alt = trimmed;
        this.block.dispatchChange();
        this.renderState();
      },
      onCancel: () => {
        this.altPopoverDetach = null;
        anchor.setAttribute('aria-expanded', 'false');
        this.root?.removeAttribute('data-alt-open');
      },
    });
  }

  private deleteBlock(): void {
    const blocks = (this.api as unknown as {
      blocks?: {
        delete?: (index: number) => void;
        getBlockIndex?: (id: string) => number | undefined;
      };
    }).blocks;
    // `delete` takes an index; an id string would miss, or hit whatever block sits at that index.
    const index = blocks?.getBlockIndex?.(this.block.id);

    if (index !== undefined) {
      blocks?.delete?.(index);
    }
  }

  private download(): void {
    void downloadImage(this.data.url, this.data.fileName);
  }

  private copyUrl(): void {
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      void clip.writeText(this.data.url);
    }
  }
}
