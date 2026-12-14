import type { ContrastMode } from '../../../types/api/contrast';

export interface ContrastChangedPayload {
  value: ContrastMode;
}

/**
 * Fired when the host changes the contrast mode at runtime through
 * `editor.contrast.set`. Tab sync listens to it.
 *
 * Kept out of the public `SettingChanged` union: widening that published
 * union would break a consumer's exhaustive switch on `setting`.
 * Like SettingChanged, never fired for the boot config or the pre-ready replay.
 */
export const ContrastChanged = 'contrast:changed';
