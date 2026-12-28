import type { EmojiPicker, EmojiPickerHandlers, EmojiPickerOptions } from '../../tools/callout/emoji-picker';
import type { chooseLanding, playLanding } from '../../tools/callout/emoji-landing';
import { loadEmojiGrid } from '../utils/emoji/emoji-data';
import { prefetchEmojiPickerData } from '../utils/emoji/emoji-prefetch';
import { onDemand } from '../utils/on-demand';
import { openWhenLoaded, type LateHandle } from '../utils/open-when-loaded';

interface EmojiPickerCode {
  Picker: typeof EmojiPicker;
  landings: { chooseLanding: typeof chooseLanding; playLanding: typeof playLanding };
}

/** The picker and its landings, for the core and every tool. A tool that opens the picker lists it in `blok.editingParts`. */
export const emojiPickerCode = /* @__PURE__ */ onDemand((): Promise<EmojiPickerCode> => Promise.all([
  import('../../tools/callout/emoji-picker'),
  import('../../tools/callout/emoji-landing'),
]).then(([{ EmojiPicker: Picker }, landings]) => ({ Picker, landings })));

/** With the emojis too: from here on the picker takes keys at once. */
export const readyPicker = /* @__PURE__ */ onDemand(async (): Promise<EmojiPickerCode> => {
  const [code] = await Promise.all([emojiPickerCode.load(), loadEmojiGrid()]);

  return code;
});

/**
 * Downloads all a first open needs. A failure stays silent: the click tries again.
 * @param locale - editor locale, whose emoji names come along
 */
export const prefetchEmojiPicker = (locale: string): void => {
  prefetchEmojiPickerData(locale);
  void readyPicker.load().catch(() => undefined);
};

interface OpenHandlers extends Omit<EmojiPickerHandlers, 'returnTo'> {
  /** Puts the picker in the document. By default it goes to the body. */
  mount?: (element: HTMLElement) => void;
  /** Asked when the code arrives after the click: false opens nothing. */
  wanted?: () => boolean;
}

const mountOnBody = (element: HTMLElement): void => {
  if (!element.isConnected) document.body.append(element);
};

/** The emoji picker, whose code may still be downloading at the click that opens it. */
export class LateEmojiPicker {
  private picker: EmojiPicker | null = null;
  private waiting: { anchor: HTMLElement; handle: LateHandle } | null = null;

  constructor(private readonly options: Omit<EmojiPickerOptions, 'onSelect' | 'onRemove'>) {}

  public isOpen(): boolean {
    return this.picker?.isOpen() === true || this.waiting?.handle.isOpen === true;
  }

  public open(anchor: HTMLElement, anchorRect: DOMRect | undefined, options: OpenHandlers): void {
    if (this.waiting?.handle.isOpen === true) {
      if (this.waiting.anchor === anchor) return;
      this.waiting.handle.cancel();
    }
    const { mount = mountOnBody, wanted, ...handlers } = options;
    const focused = document.activeElement;
    const handle = openWhenLoaded({
      part: readyPicker,
      label: this.options.label ?? this.options.i18n.t('tools.callout.editIcon'),
      anchor,
      wanted,
      open: ({ Picker }) => {
        this.waiting = null;

        const picker = this.picker ?? new Picker({ ...handlers, ...this.options });

        this.picker = picker;
        mount(picker.getElement());

        return {
          get isOpen() {
            return picker.isOpen();
          },
          close: () => picker.close(),
          cancel: () => picker.close(),
          shown: picker.open(anchor, anchorRect, { ...handlers, returnTo: focused === document.body ? null : focused }),
        };
      },
      onClose: () => {
        this.waiting = null;
        // The field that held the typed letters is gone, and the focus with it.
        if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus({ preventScroll: true });
      },
    });

    if (readyPicker.loaded === null) this.waiting = { anchor, handle };
  }

  public close(): void {
    if (this.waiting?.handle.isOpen === true) this.waiting.handle.cancel();
    if (this.picker?.isOpen() === true) this.picker.close();
  }

  public destroy(): void {
    this.close();
    this.picker?.getElement().remove();
    this.picker = null;
  }
}
