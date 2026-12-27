import { onDemand } from '../../utils/on-demand';
import type { PickerCode } from './icon-control';

const picker = /* @__PURE__ */ onDemand((): Promise<PickerCode> => Promise.all([
  import('../../../tools/callout/emoji-picker'),
  import('../../../tools/callout/emoji-landing'),
]).then(([{ EmojiPicker: Picker }, landings]) => ({ Picker, landings })));

/**
 * The picker and its landings load on first open, so the bare editor bundle
 * does not carry them.
 */
export const loadPicker = (): Promise<PickerCode> => picker.load();
