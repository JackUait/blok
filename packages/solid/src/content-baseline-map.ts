import type { LooseOutputData, OutputData } from '@/types';

/** Lets `render()` and `clear()` tell `createBlok` that the content changed without `data`. */
export interface ContentBaseline {
  /**
   * Record what the editor shows now. Without it, setting `data` back to an
   * earlier document looks like an echo and is never drawn.
   */
  markRendered(content: OutputData | LooseOutputData | null): void;
}

const baselines = new WeakMap<WeakKey, ContentBaseline>();

export function setContentBaseline(editor: WeakKey, baseline: ContentBaseline): void {
  baselines.set(editor, baseline);
}

export function getContentBaseline(editor: WeakKey): ContentBaseline | undefined {
  return baselines.get(editor);
}

export function removeContentBaseline(editor: WeakKey): void {
  baselines.delete(editor);
}
