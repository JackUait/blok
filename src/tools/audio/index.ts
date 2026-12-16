import { describeAudio } from '../../shared/tool-descriptions/audio';
import { linkClipboardHtml } from '../../shared/clipboard-html';
import { MEDIA_ACTION_HANDLERS } from '../../shared/tool-actions/media';
import { audioSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  AssetKind,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  FilePasteEvent,
  PasteConfig,
  PasteEvent,
  PatternPasteEvent,
  ToolboxConfig,
  SanitizerConfig,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import type { AudioAlignment, AudioConfig, AudioData } from '../../../types/tools/audio';
import {
  IconAlignCenter20,
  IconAlignLeft20,
  IconAlignRight20,
  IconCaption20,
  IconCollapseFullscreen20,
  IconCopy20,
  IconDownload20,
  IconImage20,
  IconMusic20,
  IconPlayerLoop20,
  IconReplace20,
  IconTrash20,
} from '../../components/icons';
import { renderUploadingState, type UploadingStateElement } from '../image/uploading-state';
import { deliverToRebuiltBlock, putBackOnRebuiltBlock } from '../image/detached-upload';
import { DEFAULT_CAPTION_PLACEHOLDER, DEFAULT_MIME_TYPES, URL_PATTERN } from './constants';
import { renderEmptyState, type EmptyStateElement } from './empty-state';
import { tr } from './i18n';
import { renderCaptionRow, renderCoverArt, renderErrorState, renderNowPlaying, type ErrorService, type ErrorState } from './ui';
import { openCoverPicker, validateCoverFile, type CoverPickerHandle } from './cover-picker';
import { attachControls, type ControlsHandle } from './controls';
import { attachInkCover, type InkCoverHandle } from './cover-ink';
import { attachWaveform, decodePeaks, type WaveformHandle } from './waveform';
import { attachWire } from './wire';
import { readTrackMetadata, resolveCover } from './metadata';
import { Uploader, AudioUploadError, type UploadResult } from './uploader';
import { parseTooLargeDetail, uploadErrorMessage } from '../../components/utils/upload-error-message';
import { uploadErrorLines, type UploadErrorLineKeys, type UploadErrorLines } from '../../components/utils/upload-error-lines';
import { formatBytes } from '../../components/utils/format-bytes';
import { resolveUploadError } from '../../components/utils/media-upload-error';
import { pickDisplayMaxSize } from '../../components/utils/max-size';
import { logLabeled } from '../../components/utils/logger';
import { safeDownloadHref } from '../../components/utils/sanitize-url';
import { renderAudioPreview } from './preview';
import { overrideStatic } from '../../components/utils/override-static';
import { whenNearViewport } from '../../components/utils/near-viewport';
import type { LazySheet } from '../../components/utils/lazy-styles';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

type ToolState = 'EMPTY' | 'LOADING' | 'RENDERED' | 'ERROR';

const ERROR_LINE_KEYS: UploadErrorLineKeys = {
  failed: 'tools.audio.errorUploadFailed',
  failedDetail: 'tools.audio.errorUploadFailedDetail',
  tooLargeTitle: 'tools.audio.errorFileTooLargeTitle',
  tooLargeDetail: 'tools.audio.errorFileTooLargeDetail',
  unsupportedTitle: 'tools.audio.errorUnsupportedTitle',
  unsupportedDetail: 'tools.audio.errorUnsupportedDetail',
  invalidUrlTitle: 'tools.audio.errorInvalidUrlTitle',
  invalidUrlDetail: 'tools.audio.errorInvalidUrlDetail',
};

/** The title for a link the named service will not let us play. */
const SHARE_LINK_TITLES: Record<string, string | undefined> = {
  GOOGLE_DRIVE_NEEDS_UPLOADER: 'tools.audio.errorGoogleDriveTitle',
  ONEDRIVE_NEEDS_UPLOADER: 'tools.audio.errorOneDriveTitle',
};

/** English for a host that has not registered these keys. */
const ERROR_LINE_FALLBACKS: Record<string, string | undefined> = {
  'tools.audio.errorUploadFailed': 'Upload failed',
  'tools.audio.errorUploadFailedDetail': 'Check your connection and try again.',
  'tools.audio.errorFileTooLargeTitle': 'Audio is too large',
  'tools.audio.errorFileTooLargeDetail': '{size} exceeds the {max} limit.',
  'tools.audio.errorUnsupportedTitle': 'This file type isn’t supported',
  'tools.audio.errorUnsupportedDetail': 'Choose a different file.',
  'tools.audio.errorInvalidUrlTitle': 'This link doesn’t work',
  'tools.audio.errorInvalidUrlDetail': 'Check the link and try again.',
  'tools.audio.errorGoogleDriveTitle': 'Google Drive audio can’t play here',
  'tools.audio.errorOneDriveTitle': 'OneDrive audio can’t play here',
  'tools.audio.errorShareLinkDetail': 'Download the file and upload it here instead.',
};

export class AudioTool implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'audio';
  }

  /** Core loads these before the first render. Subclasses inherit it. */
  public static get 'blok.toolSheets'(): LazySheet[] {
    return ['media'];
  }

  public static get describe(): typeof describeAudio {
    return describeAudio;
  }

  public static set describe(value: typeof describeAudio) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): typeof MEDIA_ACTION_HANDLERS.audio {
    return MEDIA_ACTION_HANDLERS.audio;
  }

  public static set actionHandlers(value: typeof MEDIA_ACTION_HANDLERS.audio) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly config: AudioConfig;
  private readonly uploader: Uploader;
  private data: AudioData;
  private readOnly: boolean;
  /** Rebuilt by this client's undo/redo: block data outranks the viewer's stored loop preference. */
  private readonly isReplay: boolean;
  private root: HTMLElement | null = null;
  private state: ToolState;
  private uploadingEl: UploadingStateElement | null = null;
  private lastFileName: string | null = null;
  /** The error card's title and detail. */
  private errorLines: UploadErrorLines | null = null;
  private errorService: ErrorService | undefined;
  /** File size and limit in bytes, when the failure was a file over the limit. */
  private errorSizes: { size: number; max: number } | null = null;
  private errorCard: ErrorState | null = null;
  private lastSource: { kind: 'file'; file: File } | { kind: 'url'; url: string } | null = null;
  private controlsHandle: ControlsHandle | null = null;
  private stopNearWatch: () => void = () => undefined;
  private waveformHandle: WaveformHandle | null = null;
  private inkHandle: InkCoverHandle | null = null;
  private destroyed = false;
  private coverPicker: CoverPickerHandle | null = null;
  /** Pending fallback timer for the caption collapse-out animation. */
  private captionExitTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: BlockToolConstructorOptions<AudioData, AudioConfig>) {
    this.api = options.api;
    this.block = options.block;
    this.config = options.config ?? {};
    this.readOnly = options.readOnly;
    this.data = { ...options.data, url: options.data?.url ?? '' };
    this.state = this.data.url ? 'RENDERED' : 'EMPTY';
    this.uploader = new Uploader(this.config, this.api.uploader);
    // A peer's change is not this viewer's undo, so their preference stays.
    this.isReplay = options.origin === 'replay' && options.replaySource !== 'remote';
  }

  public render(): HTMLElement {
    const root = document.createElement('div');
    root.setAttribute('data-blok-tool', 'audio');
    this.root = root;
    this.renderState();
    return root;
  }

  public save(_block?: HTMLElement): AudioData {
    const out: AudioData = { url: this.data.url };
    // Collab keeps `caption`/`title`/`artist` as a Y.Text for character-level merging. A
    // non-string here would fall through to a whole-key set that replaces that
    // Y.Text for good, so an out-of-contract value is dropped, not coerced.
    if (typeof this.data.caption === 'string') out.caption = this.data.caption;
    if (this.data.captionVisible !== undefined) out.captionVisible = this.data.captionVisible;
    if (typeof this.data.title === 'string') out.title = this.data.title;
    if (typeof this.data.artist === 'string') out.artist = this.data.artist;
    if (this.data.coverUrl !== undefined) out.coverUrl = this.data.coverUrl;
    if (this.data.loop) out.loop = true;
    if (this.data.compact) out.compact = true;
    if (this.data.width !== undefined) out.width = this.data.width;
    if (this.data.alignment !== undefined) out.alignment = this.data.alignment;
    if (this.data.fileName !== undefined) out.fileName = this.data.fileName;
    if (this.data.mimeType !== undefined) out.mimeType = this.data.mimeType;
    if (this.data.duration !== undefined) out.duration = this.data.duration;
    if (this.data.peaks !== undefined) out.peaks = this.data.peaks;
    if (typeof this.data.motion === 'string') out.motion = this.data.motion;
    return out;
  }

  public validate(data: AudioData): boolean {
    return typeof data.url === 'string' && data.url.length > 0;
  }

  /** A link to the audio. The cover is left out, or a paste makes it an image. */
  public static clipboardHtml(data: AudioData): string | null {
    return linkClipboardHtml(data.url, [data.title, data.fileName], data);
  }

  /** The menu's first group, in Notion's order; Blok's other rows go under More options (RULES M7). */
  public static get blockMenu(): { rows: string[] } {
    return { rows: ['audio-replace', 'audio-caption'] };
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconMusic20,
      titleKey: 'audio',
      searchTerms: ['audio', 'music', 'sound', 'song', 'mp3', 'track', 'media', 'podcast', 'voice', 'recording'],
      section: 'media',
      preview: { render: renderAudioPreview, descriptionKey: 'toolbox.preview.audio' },
    };
  }

  /**
   * Plain text and bare URLs: an HTML parse would cut text at `<` and turn `&` into `&amp;`.
   */
  public static get sanitize(): SanitizerConfig {
    return audioSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get frameRadius(): string {
    return 'var(--blok-radius-block)';
  }

  public static get assetKind(): AssetKind {
    return 'audio';
  }

  public static get pasteConfig(): PasteConfig {
    return {
      patterns: { audio: URL_PATTERN },
      files: { mimeTypes: ['audio/*'] },
    };
  }

  public onPaste(event: PasteEvent): void {
    const sources = this.config.sources;
    if (event.type === 'pattern') {
      if (sources === 'upload') return;
      this.startUrl((event as PatternPasteEvent).detail.data);
      return;
    }
    if (event.type === 'file') {
      if (sources === 'url') return;
      this.startUpload((event as FilePasteEvent).detail.file);
    }
  }

  public getToolbarAnchorElement(): HTMLElement | undefined {
    // Anchor on the top-of-card marker so the +/tunes buttons sit flush with the
    // top of the cover art. Fall back to the figure if the marker isn't present.
    return (
      this.root?.querySelector<HTMLElement>('[data-role="audio-toolbar-anchor"]') ??
      this.root?.querySelector<HTMLElement>('[data-role="audio-figure"]') ??
      undefined
    );
  }

  public setReadOnly(state: boolean): void {
    this.readOnly = state;
    this.renderState();
  }

  public renderSettings(): MenuConfig {
    const i18n = this.api.i18n;
    const current: AudioAlignment = this.data.alignment ?? 'center';
    const captionVisible = this.isCaptionVisible();
    const alignments: { value: AudioAlignment; title: string; icon: string }[] = [
      { value: 'left', title: tr(i18n, 'tools.audio.alignmentLeft', 'Align left'), icon: IconAlignLeft20 },
      { value: 'center', title: tr(i18n, 'tools.audio.alignmentCenter', 'Align center'), icon: IconAlignCenter20 },
      { value: 'right', title: tr(i18n, 'tools.audio.alignmentRight', 'Align right'), icon: IconAlignRight20 },
    ];
    const alignIcon = alignments.find((a) => a.value === current)?.icon ?? alignments[1].icon;

    return [
      {
        icon: alignIcon,
        title: tr(i18n, 'tools.audio.alignment', 'Alignment'),
        name: 'audio-alignment',
        children: {
          width: menuWidthPx('audio-alignment', i18n.getLocale?.()),
          items: alignments.map((a) => ({
            icon: a.icon,
            title: a.title,
            name: `audio-alignment-${a.value}`,
            isActive: current === a.value,
            closeOnActivate: true,
            onActivate: (): void => this.setAlignment(a.value),
          })),
        },
      },
      {
        icon: IconCaption20,
        title: tr(i18n, 'tools.audio.caption', 'Caption'),
        name: 'audio-caption',
        isActive: captionVisible,
        closeOnActivate: true,
        onActivate: (): void => this.toggleCaption(),
      },
      {
        icon: IconCollapseFullscreen20,
        title: tr(i18n, 'tools.audio.compact', 'Compact'),
        name: 'audio-compact',
        isActive: this.data.compact === true,
        closeOnActivate: true,
        onActivate: (): void => this.toggleCompact(),
      },
      {
        icon: IconPlayerLoop20,
        title: tr(i18n, 'tools.audio.loop', 'Loop'),
        name: 'audio-loop',
        isActive: this.data.loop === true,
        closeOnActivate: true,
        onActivate: (): void => this.toggleLoop(),
      },
      {
        icon: IconReplace20,
        title: tr(i18n, 'tools.audio.replace', 'Replace audio'),
        name: 'audio-replace',
        closeOnActivate: true,
        onActivate: (): void => this.transitionToEmpty(),
      },
      {
        icon: IconImage20,
        title: tr(i18n, 'tools.audio.coverSet', 'Set cover image'),
        name: 'audio-cover-set',
        closeOnActivate: true,
        onActivate: (): void => this.openCoverPicker(),
      },
      ...(this.data.coverUrl
        ? [{
          icon: IconTrash20,
          title: tr(i18n, 'tools.audio.coverRemove', 'Remove cover'),
          name: 'audio-cover-remove',
          closeOnActivate: true,
          onActivate: (): void => this.removeCover(),
        }]
        : []),
      {
        icon: IconDownload20,
        title: tr(i18n, 'tools.audio.download', 'Download'),
        name: 'audio-download',
        // A stored URL with a non-downloadable scheme (javascript:, data:text/html)
        // has nothing to download — the item stays visible but inert.
        isDisabled: safeDownloadHref(this.data.url) === null,
        closeOnActivate: true,
        onActivate: (): void => this.download(),
      },
      {
        icon: IconCopy20,
        title: tr(i18n, 'tools.audio.copyUrl', 'Copy URL'),
        name: 'audio-copy-url',
        closeOnActivate: true,
        onActivate: (): void => this.copyUrl(),
      },
    ];
  }

  public removed(): void {
    this.destroyed = true;
    this.destroy();
    // Local blob: urls are never revoked here: undo can bring the block back.
  }

  /**
   * Editor teardown: `editor.destroy()` calls this, never `removed()`.
   * It leaves `destroyed` alone: that flag routes a late upload to a rebuilt block.
   */
  public destroy(): void {
    this.stopNearWatch();
    if (this.captionExitTimer) { clearTimeout(this.captionExitTimer); this.captionExitTimer = null; }
    this.controlsHandle?.destroy();
    this.controlsHandle = null;
    this.waveformHandle?.destroy();
    this.waveformHandle = null;
    this.inkHandle?.destroy();
    this.inkHandle = null;
    this.errorCard?.destroy();
    this.errorCard = null;
    this.coverPicker?.close();
    this.coverPicker = null;
  }

  private startUpload(file: File): void {
    const source = { kind: 'file', file } as const;

    this.lastFileName = file.name;
    this.lastSource = source;
    this.state = 'LOADING';
    this.renderState();
    // Choosing the file is the edit, so the upload's result can join its undo step.
    const before = this.data.fileName;

    this.data = { ...this.data, fileName: file.name };
    this.block.dispatchChange();
    const fromUrl = this.data.url;

    void this.uploader
      .handleFile(file, { onProgress: (p) => this.uploadingEl?.setProgress(p) })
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
    if (this.destroyed) {
      putBackOnRebuiltBlock(this.api, this.block, { fileName: before }, { fileName: source.file.name }, ['fileName']);

      return;
    }
    if (this.lastSource !== source) return;
    this.applyError(err, { file: source.file });
    if (this.data.fileName !== source.file.name) return;
    this.data = { ...this.data, fileName: before };
    this.block.dispatchChange({ derived: true, from: ['fileName'] });
  }

  private startUrl(url: string): void {
    const source = { kind: 'url', url } as const;
    const before = this.data.url;

    this.lastFileName = null;
    this.lastSource = source;
    this.state = 'LOADING';
    this.renderState();
    // Entering the link is the edit, so what the upload produces can join its undo step.
    this.data = { ...this.data, url };
    this.block.dispatchChange();
    void this.uploader
      .handleUrl(url, { onProgress: (p) => this.uploadingEl?.setProgress(p) })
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
    if (this.destroyed) {
      putBackOnRebuiltBlock(this.api, this.block, { url: before }, { url: source.url }, ['url']);

      return;
    }
    if (this.lastSource !== source) return;
    this.applyError(err, { url: source.url });
    if (this.data.url !== source.url) return;
    this.data = { ...this.data, url: before };
    this.block.dispatchChange({ derived: true, from: ['url'] });
  }

  /**
   * A finished upload of a link the user entered. It lands only while the
   * block still shows that link, and as derived data: the edit was the link.
   * @param result - what the uploader returned
   * @param source - the job, still `lastSource` unless cancelled or replaced
   */
  private applyUrlUpload(result: UploadResult, source: { kind: 'url'; url: string }): void {
    // `removed()` set this: the Block this tool rendered into was destroyed
    // while the upload ran, so `dispatchChange` would reach nobody.
    if (this.destroyed) {
      deliverToRebuiltBlock(this.api, this.block, 'Audio', this.resultDelta(result), { url: source.url }, ['url']);

      return;
    }
    if (this.lastSource !== source || this.data.url !== source.url) return;
    this.showResult(result);
    this.block.dispatchChange({ derived: true, from: ['url'] });
    // Enrichment needs the bytes, so a URL insert fetches them (CORS may
    // block it; the player then keeps the plain scrubber).
    void this.fetchForEnrichment(result.url);
  }

  /**
   * A finished file upload. It lands only while the block still shows the
   * pick that started it, and as derived data: the edit was the pick.
   * @param result - what the uploader returned
   * @param source - the job, still `lastSource` unless cancelled or replaced
   * @param fromUrl - `data.url` when the job started
   */
  private applyUpload(result: UploadResult, source: { kind: 'file'; file: File }, fromUrl: string): void {
    const { file } = source;

    if (this.destroyed) {
      deliverToRebuiltBlock(this.api, this.block, 'Audio', this.resultDelta(result, file), { url: fromUrl, fileName: file.name }, ['fileName']);

      return;
    }
    if (this.lastSource !== source || this.data.url !== fromUrl) return;
    this.showResult(result, file);
    this.block.dispatchChange({ derived: true, from: ['fileName'] });
    this.enrich(file, result.url);
  }

  private resultDelta(result: UploadResult, file?: File): Partial<AudioData> {
    const delta: Partial<AudioData> = { url: result.url };
    const fileName = result.fileName ?? this.lastFileName;

    if (fileName !== null && fileName !== undefined) delta.fileName = fileName;
    if (file?.type) delta.mimeType = file.type;

    return delta;
  }

  private showResult(result: UploadResult, file?: File): void {
    this.data = {
      ...this.data,
      url: result.url,
      fileName: result.fileName ?? this.lastFileName ?? this.data.fileName,
      mimeType: file?.type || this.data.mimeType,
    };
    this.errorLines = null;
    this.state = 'RENDERED';
    this.renderState();
  }

  private async fetchForEnrichment(url: string): Promise<void> {
    try {
      const response = await fetch(url);
      if (!response.ok) return;
      const blob = await response.blob();
      if (this.destroyed || this.data.url !== url) return;
      this.enrich(new File([blob], this.data.fileName ?? 'audio', { type: blob.type }), url);
    } catch { /* CORS or network failure — leave the player without a waveform */ }
  }

  /**
   * Decodes waveform peaks and reads track metadata from the audio bytes.
   * `forUrl` guards against a replace racing the async work: results are
   * dropped when the block no longer plays the URL they were decoded for.
   */
  private enrich(file: File, forUrl: string): void {
    const stale = (): boolean => this.destroyed || this.data.url !== forUrl;

    // Metadata: title, artist, cover
    void readTrackMetadata(file)
      .then(async (meta) => {
        if (stale()) return;
        const dirty = { value: false };
        if (meta.title) { this.data.title = meta.title; dirty.value = true; }
        if (meta.artist) { this.data.artist = meta.artist; dirty.value = true; }
        if (meta.cover) {
          // Artwork is a nice-to-have, so a failure must not strand the track —
          // but it is logged rather than swallowed, since a silent drop reads
          // exactly like a track that carries no artwork at all.
          const coverUrl = await resolveCover(meta.cover, this.api.uploader, this.block.name)
            .catch((error: unknown) => {
              logLabeled('Audio: could not store the track\'s embedded cover art', 'warn', error);

              return undefined;
            });

          if (coverUrl) { this.data.coverUrl = coverUrl; dirty.value = true; }
        }
        if (stale()) return;
        if (dirty.value) {
          this.renderState();
          this.block.dispatchChange({ derived: true, from: ['url'] });
        }
      })
      .catch(() => { /* leave player working without metadata */ });

    // Waveform peaks + duration
    void decodePeaks(file)
      .then((decoded) => {
        if (stale()) return;
        if (decoded && decoded.peaks.length) {
          this.data.peaks = decoded.peaks;
          this.data.duration = decoded.duration;
          if (decoded.motion) this.data.motion = decoded.motion;
          this.renderState();
          this.block.dispatchChange({ derived: true, from: ['url'] });
        }
      })
      .catch(() => { /* leave player working without waveform */ });
  }

  private applyError(err: unknown, source: { file?: File; url?: string }): void {
    const own = err instanceof AudioUploadError ? err : null;
    const message = this.uploadErrorText(own);
    const outcome = resolveUploadError({
      tool: 'audio',
      error: own,
      cause: err,
      message,
      source,
      onUploadError: this.config.onUploadError,
    });

    this.errorLines = outcome.kind === 'message' ? this.linesFor(own, message, outcome.message) : null;
    this.errorService = errorServiceOf(own);
    this.errorSizes = own?.code === 'FILE_TOO_LARGE' ? parseTooLargeDetail(own.detail) : null;
    this.state = outcome.kind === 'message' ? 'ERROR' : 'EMPTY';
    this.renderState();
  }

  /**
   * The error card's two lines. `uploadErrorText` is the same failure as one
   * sentence, which is what `onUploadError` receives.
   */
  private linesFor(err: AudioUploadError | null, own: string, shown: string): UploadErrorLines {
    const t = (key: string): string => tr(this.api.i18n, key, ERROR_LINE_FALLBACKS[key] ?? key);
    const shareTitle = SHARE_LINK_TITLES[err?.code ?? ''];

    // A share link has its own advice, unless the host app replaced our sentence.
    if (shareTitle !== undefined && shown === own) {
      return { title: t(shareTitle), detail: t('tools.audio.errorShareLinkDetail') };
    }

    return uploadErrorLines({ error: err, own, shown, t, keys: ERROR_LINE_KEYS });
  }

  private uploadErrorText(err: AudioUploadError | null): string {
    if (err?.code === 'GOOGLE_DRIVE_NEEDS_UPLOADER') {
      return tr(
        this.api.i18n,
        'tools.audio.errorGoogleDrive',
        'Audio from Google Drive can’t be played directly. Download the file and upload it here instead.',
      );
    }
    if (err?.code === 'ONEDRIVE_NEEDS_UPLOADER') {
      return tr(
        this.api.i18n,
        'tools.audio.errorOneDrive',
        'Audio from OneDrive can’t be played directly. Download the file and upload it here instead.',
      );
    }

    return err
      ? uploadErrorMessage(err, (key) => this.api.i18n.t(key), {
        tooLarge: 'tools.audio.errorFileTooLarge',
        generic: 'tools.audio.errorUploadFailed',
      })
      : tr(this.api.i18n, 'tools.audio.errorUploadFailed', 'Upload failed');
  }

  private syncRootAttributes(): void {
    if (!this.root) return;
    const r = this.root;
    r.setAttribute('data-state', this.state.toLowerCase());
    r.setAttribute('data-align', this.data.alignment ?? 'center');
    r.setAttribute('data-caption', this.isCaptionVisible() ? 'on' : 'off');
    r.setAttribute('data-compact', this.data.compact ? 'on' : 'off');
  }

  private renderState(): void {
    if (!this.root) return;
    if (this.captionExitTimer) { clearTimeout(this.captionExitTimer); this.captionExitTimer = null; }
    this.controlsHandle?.destroy();
    this.controlsHandle = null;
    this.waveformHandle?.destroy();
    this.waveformHandle = null;
    this.inkHandle?.destroy();
    this.inkHandle = null;
    this.errorCard?.destroy();
    this.errorCard = null;
    this.stopNearWatch();
    this.root.replaceChildren();
    this.uploadingEl = null;
    this.syncRootAttributes();
    this.root.toggleAttribute(DATA_ATTR.plateFlat, this.state === 'RENDERED');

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
  }

  private renderEmpty(): void {
    if (!this.root) return;
    const el: EmptyStateElement = renderEmptyState({
      onFile: (file) => this.startUpload(file),
      onUrl: (url) => this.startUrl(url),
      acceptTypes: this.config.types,
      maxSize: pickDisplayMaxSize(this.config.maxSize),
      sources: this.config.sources,
      i18n: this.api.i18n,
    });
    this.root.appendChild(el);
  }

  private renderLoading(): void {
    if (!this.root) return;
    const statusLabel = this.lastFileName === null
      ? tr(this.api.i18n, 'tools.audio.uploading', 'Uploading…')
      : undefined;
    this.uploadingEl = renderUploadingState({
      fileName: this.lastFileName,
      onCancel: () => this.transitionToEmpty(),
      preview: 'audio',
      i18n: this.api.i18n,
      ...(statusLabel !== undefined ? { statusLabel } : {}),
    });
    this.root.appendChild(this.uploadingEl);
  }

  private renderError(): void {
    if (!this.root) return;
    const canUpload = !this.readOnly && this.config.sources !== 'url';
    this.errorCard = renderErrorState({
      ...(this.errorLines ?? this.linesFor(null, '', '')),
      service: this.errorService,
      ...(this.errorSizes
        ? {
          tooLarge: {
            size: formatBytes(this.errorSizes.size),
            limit: tr(this.api.i18n, 'tools.audio.emptyMaxSize', 'max {size}').replace(/\{size\}/g, formatBytes(this.errorSizes.max)),
          },
        }
        : {}),
      replaceLabel: tr(this.api.i18n, 'tools.audio.errorReplace', 'Replace'),
      onReplace: () => this.transitionToEmpty(),
      ...(canUpload
        ? {
          upload: {
            label: tr(this.api.i18n, 'tools.audio.emptyChooseFile', 'Choose audio'),
            accept: (this.config.types ?? [...DEFAULT_MIME_TYPES]).join(','),
            onFile: (file: File) => this.startUpload(file),
          },
        }
        : {}),
    });
    this.root.appendChild(this.errorCard.element);
  }

  private renderRendered(): void {
    if (!this.root) return;
    const titlePlaceholder = tr(this.api.i18n, 'tools.audio.titlePlaceholder', 'Title');
    const artistPlaceholder = tr(this.api.i18n, 'tools.audio.artistPlaceholder', 'Author');

    const { figure, audio, waveformMount, title, artist, body, coverButton, ink } = renderNowPlaying(this.data, {
      editable: !this.readOnly,
      titlePlaceholder,
      artistPlaceholder,
      coverChangeLabel: tr(this.api.i18n, 'tools.audio.coverChange', 'Change cover'),
    });

    // The figure, not the <audio>: without `controls` it is display:none and never intersects.
    this.stopNearWatch = whenNearViewport(figure, () => {
      audio.preload = 'metadata';
    });

    this.mountTrackDrawing(figure, audio, waveformMount);
    if (ink) this.inkHandle = attachInkCover({ canvas: ink, media: audio, motion: this.data.motion, peaks: this.data.peaks });

    // Transport controls — appended into the right-column body (under waveform)
    this.controlsHandle = attachControls({
      media: audio,
      figure,
      data: this.data,
      i18n: this.api.i18n,
      restoreLoop: !this.isReplay,
      onLoopChange: (loop) => {
        this.data.loop = loop || undefined;
        this.block.dispatchChange();
      },
    });
    body.appendChild(this.controlsHandle.element);

    // Wire title/artist blur handlers
    title.addEventListener('blur', () => {
      const next = title.textContent ?? '';
      if (next !== this.data.title) {
        this.data.title = next || undefined;
        this.block.dispatchChange();
      }
    });
    artist.addEventListener('blur', () => {
      const next = artist.textContent ?? '';
      if (next !== this.data.artist) {
        this.data.artist = next || undefined;
        this.block.dispatchChange();
      }
    });

    coverButton?.addEventListener('click', () => this.openCoverPicker());

    this.root.appendChild(figure);
    // Under the card, not in it: Notion measures the caption from the card's edge.
    if (this.isCaptionVisible()) {
      this.root.appendChild(this.createCaptionRow());
    }
  }

  /** Build a caption row (with its blur handler wired) ready to mount. */
  private createCaptionRow(): HTMLElement {
    const placeholder = this.config.captionPlaceholder
      ?? tr(this.api.i18n, 'tools.audio.captionPlaceholder', DEFAULT_CAPTION_PLACEHOLDER);
    const row = renderCaptionRow({
      value: this.data.caption ?? '',
      placeholder,
      editable: !this.readOnly,
    });
    const captionEl = row.querySelector<HTMLElement>('[data-role="audio-caption"]');
    captionEl?.addEventListener('blur', () => {
      const next = captionEl.textContent ?? '';
      if (next !== this.data.caption) {
        this.data.caption = next || undefined;
        this.block.dispatchChange();
      }
    });
    return row;
  }

  /**
   * The caption is opt-in: a fresh player carries no `captionVisible` flag and
   * shows no caption row until the setting is switched on. Content saved before
   * the switch to opt-in has no flag either but does carry caption text — that
   * text keeps its row so existing captions never silently disappear.
   */
  private isCaptionVisible(): boolean {
    return this.data.captionVisible ?? Boolean(this.data.caption);
  }

  private prefersReducedMotion(): boolean {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  private setAlignment(next: AudioAlignment): void {
    if (this.data.alignment === next) return;
    this.data.alignment = next;
    this.block.dispatchChange();
    this.renderState();
  }

  private toggleCaption(): void {
    const enabling = !this.isCaptionVisible();
    this.data.captionVisible = enabling;
    // Removing the caption clears its text too, so re-enabling starts fresh
    // rather than resurrecting the old text.
    if (!enabling) this.data.caption = undefined;
    this.block.dispatchChange();

    const figure = this.root?.querySelector<HTMLElement>('[data-role="audio-figure"]');
    // No live card to animate (or motion is off) — fall back to an instant
    // re-render so the caption snaps in/out.
    if (!figure || this.prefersReducedMotion()) {
      this.renderState();
      return;
    }
    this.syncRootAttributes();
    if (enabling) this.animateCaptionIn(figure);
    else this.animateCaptionOut();
  }

  private animateCaptionIn(figure: HTMLElement): void {
    const existing = this.root?.querySelector<HTMLElement>('[data-role="audio-caption-row"]');
    if (existing) {
      // A collapse-out was mid-flight — cancel it and re-open in place.
      if (this.captionExitTimer) { clearTimeout(this.captionExitTimer); this.captionExitTimer = null; }
      existing.classList.remove('is-collapsed');
      return;
    }
    const row = this.createCaptionRow();
    // Appended at full height immediately (a single layout step); is-collapsed
    // only offsets/fades the inner, so the reveal animates on the compositor.
    row.classList.add('is-collapsed');
    figure.after(row);
    // Commit the collapsed start frame, then settle the inner into place.
    row.offsetHeight;
    row.classList.remove('is-collapsed');
  }

  private animateCaptionOut(): void {
    const row = this.root?.querySelector<HTMLElement>('[data-role="audio-caption-row"]');
    if (!row) return;
    row.classList.add('is-collapsed');
    const finish = (): void => {
      if (this.captionExitTimer) { clearTimeout(this.captionExitTimer); this.captionExitTimer = null; }
      row.removeEventListener('transitionend', onEnd);
      row.remove();
    };
    const onEnd = (e: TransitionEvent): void => {
      if (e.propertyName === 'opacity') finish();
    };
    row.addEventListener('transitionend', onEnd);
    // Fallback in case transitionend never fires (display:none, interrupted, etc.).
    this.captionExitTimer = setTimeout(finish, 360);
  }

  /** A compact player draws the wire. A full one draws the ridgeline when it has peaks. */
  private mountTrackDrawing(figure: HTMLElement, audio: HTMLAudioElement, mount: HTMLElement): void {
    if (this.data.compact) {
      this.waveformHandle = attachWire({ mount, media: audio, motion: this.data.motion, peaks: this.data.peaks });

      return;
    }
    if (!this.data.peaks?.length) return;
    this.waveformHandle = attachWaveform({ mount, media: audio, peaks: this.data.peaks, stage: figure });
  }

  /** Swaps the drawing in place: a re-render would rebuild the <audio> and stop a playing track. */
  private toggleCompact(): void {
    this.data.compact = this.data.compact ? undefined : true;
    this.block.dispatchChange();
    this.syncRootAttributes();
    this.waveformHandle?.destroy();
    this.waveformHandle = null;

    const figure = this.root?.querySelector<HTMLElement>('[data-role="audio-figure"]');
    const audio = figure?.querySelector<HTMLAudioElement>('[data-role="audio-media"]');
    const mount = figure?.querySelector<HTMLElement>('[data-role="audio-waveform"]');

    if (figure && audio && mount) this.mountTrackDrawing(figure, audio, mount);
  }

  private toggleLoop(): void {
    this.data.loop = this.data.loop !== true ? true : undefined;
    this.block.dispatchChange();
    this.renderState();
  }

  private transitionToEmpty(): void {
    this.data = { ...this.data, url: '' };
    this.state = 'EMPTY';
    this.lastSource = null;
    this.lastFileName = null;
    this.renderState();
    this.block.dispatchChange();
  }

  private download(): void {
    const href = safeDownloadHref(this.data.url);

    if (href === null) {
      return;
    }

    const a = document.createElement('a');
    a.href = href;
    a.download = this.data.fileName ?? '';
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private copyUrl(): void {
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      void clip.writeText(this.data.url);
    }
  }

  private openCoverPicker(): void {
    if (this.readOnly) return;
    const anchor = this.root?.querySelector<HTMLElement>('[data-role="audio-cover"]');
    if (!anchor) return;
    // The "Change cover" button is the semantic trigger: it carries the
    // aria-haspopup/aria-expanded state and regains focus when the picker
    // closes. The cover div stays the visual positioning anchor.
    const trigger = this.root?.querySelector<HTMLElement>('[data-role="audio-cover-change"]') ?? undefined;
    this.coverPicker?.close();
    // Keep the cover's hover affordance (scrim + change icon) lit while the
    // picker is open — the pointer has left the cover for the popup, so :hover
    // alone would drop it.
    anchor.classList.add('is-picker-open');
    this.coverPicker = openCoverPicker({
      anchor,
      trigger,
      i18n: this.api.i18n,
      surface: 'ink-well',
      ...(this.data.coverUrl ? { current: this.data.coverUrl } : {}),
      onFile: (file) => this.applyCoverFile(file),
      onUrl: (url) => this.applyCoverUrl(url),
      onClose: () => {
        anchor.classList.remove('is-picker-open');
        this.coverPicker = null;
      },
    });
  }

  private applyCoverFile(file: File): void {
    const error = validateCoverFile(file, this.api.i18n);
    if (error) {
      this.coverPicker?.setError(error);
      return;
    }
    // Cover art is an IMAGE asset owned by an audio block. Routing on the asset
    // kind sends it to the host's image pipeline; the audio tool's own uploader
    // is an audio endpoint and rejects it.
    void this.api.uploader
      .uploadByFile(file, { kind: 'image', tool: this.block.name })
      .then(({ url }) => {
        if (this.destroyed) {
          // Block was removed mid-upload: a no-uploader blob URL would otherwise
          // leak (it was never assigned to coverUrl, so removed() can't revoke it).
          if (url.startsWith('blob:')) URL.revokeObjectURL(url);
          return;
        }
        this.landCover(url);
      })
      .catch(() => {
        this.coverPicker?.setError(
          tr(this.api.i18n, 'tools.audio.errorUploadFailed', 'Upload failed')
        );
      });
  }

  /**
   * Sets a cover picked in the ink well, once the well has opened onto it.
   * Setting it sooner rebuilds the player under the picker and closes it mid-motion.
   */
  private landCover(url: string): void {
    const settled = this.coverPicker?.settle() ?? Promise.resolve();

    void settled.then(() => {
      if (this.destroyed) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);

        return;
      }
      this.setCover(url);
      this.root?.querySelector('[data-role="audio-cover"]')?.classList.add('is-fresh');
      this.coverPicker?.close();
    });
  }

  private applyCoverUrl(url: string): void {
    // Mirrors the audio URL path: a host that re-hosts assets gets the chance to
    // fetch this one too, so a cover survives link rot and a strict img-src.
    void this.api.uploader
      .uploadByUrl(url, { kind: 'image', tool: this.block.name })
      .then(({ url: stored }) => {
        if (this.destroyed) return;
        this.landCover(stored);
      })
      .catch(() => {
        this.coverPicker?.setError(
          tr(this.api.i18n, 'tools.audio.errorUploadFailed', 'Upload failed')
        );
      });
  }

  private setCover(url: string): void {
    // The old cover's blob: url stays alive: undo can put it back.
    this.data.coverUrl = url;
    this.swapCoverArt();
    this.block.dispatchChange();
  }

  private removeCover(): void {
    this.data.coverUrl = undefined;
    this.swapCoverArt();
    this.block.dispatchChange();
  }

  /**
   * Replaces only the art inside the cover. A full re-render would rebuild the
   * <audio> element and stop playback.
   */
  private swapCoverArt(): void {
    const cover = this.root?.querySelector<HTMLElement>('[data-role="audio-cover"]');
    const audio = this.root?.querySelector<HTMLAudioElement>('[data-role="audio-media"]');

    if (this.state !== 'RENDERED' || !cover || !audio) {
      this.renderState();

      return;
    }
    this.inkHandle?.destroy();
    this.inkHandle = null;
    // Drop the reveal and flush styles, so the next picked cover replays it.
    cover.classList.remove('is-fresh');
    cover.getBoundingClientRect();
    cover.querySelectorAll(':scope > img, :scope > [data-role="audio-cover-ink"]').forEach((el) => el.remove());

    const art = renderCoverArt(this.data.coverUrl);

    cover.prepend(art);
    if (art instanceof HTMLCanvasElement) {
      this.inkHandle = attachInkCover({ canvas: art, media: audio, motion: this.data.motion, peaks: this.data.peaks });
    }
  }
}

function errorServiceOf(err: AudioUploadError | null): ErrorService | undefined {
  if (err?.code === 'GOOGLE_DRIVE_NEEDS_UPLOADER') return 'google-drive';
  if (err?.code === 'ONEDRIVE_NEEDS_UPLOADER') return 'onedrive';

  return undefined;
}
