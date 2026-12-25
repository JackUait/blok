import type { BlokConfig, EditorWidth, OutputData } from '@bloklabs/core';

/** Payload of the `(saveWithKey)` output. */
export interface SavedWithKey {
  data: OutputData;
  /**
   * The `recreateKey` the saving editor was built with. After a document switch
   * it still names the old document, while your own id already names the new one.
   */
  recreateKey: unknown;
}

/**
 * Configuration for the Angular adapter. Same as `BlokConfig` but without
 * `holder` (the adapter owns the host element), plus the reactive `width` prop.
 * Mirrors the React adapter's `UseBlokConfig`.
 */
export type BlokAngularConfig = Omit<BlokConfig, 'holder'> & {
  /** Editor content width mode. Synced reactively after mount via `editor.width.set()`. */
  width?: EditorWidth;
};
