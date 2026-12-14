import type { Contrast } from '../../../../types/api';
import { Module } from '../../__module';

/**
 * API module for contrast mode control.
 */
export class ContrastAPI extends Module {
  public get methods(): Contrast {
    const contrastManager = this.Blok.ContrastManager;

    return {
      get: () => contrastManager.getMode(),
      set: (mode) => contrastManager.setMode(mode),
      getResolved: () => contrastManager.getResolved(),
    };
  }
}
