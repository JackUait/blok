import type { PopoverItemDefaultBaseParams } from '../../../../types/utils/popover';
import type { Block } from '../../block';
import { SelectionUtils } from '../../selection';
import { isInsidePlainTextField } from '../../inline-tools/services/inline-tool-event-manager';
import { hasMark, isMarkSpec, toggleMarkAtCaret } from '../../marks/mark-engine';

/** A format for the text that is typed next. */
export interface CaretStyle {
  name: string;
  titleKey: string;
  icon: string;
  isActive: () => boolean;
  toggle: () => void;
}

/** The formats that mean something without selected text, in the order of the row. */
const NAMES = ['bold', 'italic', 'underline', 'strikethrough', 'inlineCode'];

const caret = (): Range | null => {
  const selection = SelectionUtils.get();

  return selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
};

const isPlainItem = (config: unknown): config is PopoverItemDefaultBaseParams & Required<Pick<PopoverItemDefaultBaseParams, 'onActivate'>> =>
  typeof config === 'object' && config !== null && 'onActivate' in config && typeof config.onActivate === 'function';

const styleOf = (block: Block, name: string): CaretStyle[] => {
  const tool = block.tool.inlineTools.get(name);
  const config: unknown = tool?.create().render();

  if (tool === undefined || !isPlainItem(config)) {
    return [];
  }
  const { onActivate, isActive } = config;
  const icon = typeof config.icon === 'string' ? config.icon : '';
  const spec: unknown = Reflect.get(tool.toolClass, 'markSpec');
  const titleKey = `toolNames.${tool.titleKey ?? name}`;

  if (isMarkSpec(spec)) {
    return [{
      name,
      titleKey,
      icon,
      isActive: () => {
        const range = caret();

        return range !== null && hasMark(spec, range);
      },
      // Not the tool's own button: without selected text bold leaves the work to the browser's key.
      toggle: () => {
        const range = caret();

        if (range !== null) {
          toggleMarkAtCaret(spec, undefined, range);
        }
      },
    }];
  }

  return [{
    name,
    titleKey,
    icon,
    isActive: () => typeof isActive === 'function' && isActive(),
    toggle: () => onActivate(config),
  }];
};

/**
 * @param block - the block with the caret
 * @returns the formats its text can take
 */
export const caretStyles = (block: Block): CaretStyle[] => NAMES.flatMap((name) => styleOf(block, name));

/**
 * @param block - the block with the caret
 * @param field - where the caret is
 * @returns whether the text there can take any of them
 */
export const hasCaretStyles = (block: Block, field: Element | null): boolean =>
  field?.closest('pre') === null && !isInsidePlainTextField(field) && NAMES.some((name) => block.tool.inlineTools.has(name));
