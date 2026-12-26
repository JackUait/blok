import type { OutputData } from '../../../../types';
import type { Saver } from '../../../../types/api';
import { Module } from '../../__module';
import { logLabeled } from '../../utils';

/**
 * @class SaverAPI
 * provides with methods to save data
 */
export class SaverAPI extends Module {
  /**
   * Available methods
   * @returns {Saver}
   */
  public get methods(): Saver {
    return {
      save: (): Promise<OutputData> => this.save(),
      flush: (): Promise<void> => this.Blok.Collaboration.flush(),
    };
  }

  /**
   * Return Blok's data
   * @returns {OutputData}
   */
  public async save(): Promise<OutputData> {
    const errorText = 'Blok\'s content can not be saved in read-only mode';

    // An edit the server cannot take locks the page, and this is how the host gets it out.
    const lockedByOversizedEdit = this.Blok.Collaboration?.holdsOversizedEdit && !this.Blok.ReadOnly.isRequestedByHost;

    if (this.Blok.ReadOnly.isEnabled && !lockedByOversizedEdit) {
      logLabeled(errorText, 'warn');

      throw new Error(errorText);
    }

    const savedData = await this.Blok.Saver.save();

    if (savedData !== undefined) {
      return savedData;
    }

    const lastError = this.Blok.Saver.getLastSaveError?.();

    if (lastError instanceof Error) {
      throw lastError;
    }

    const errorMessage = lastError !== undefined
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      ? String(lastError)
      : 'Blok\'s content can not be saved because collecting data failed';

    throw new Error(errorMessage);
  }
}
