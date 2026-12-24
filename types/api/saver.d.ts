import {OutputData} from '../data-formats/output-data';

/**
 * Describes Blok`s saver API
 */
export interface Saver {
  /**
   * Saves Blok's data and returns promise with it
   *
   * @returns {Promise<OutputData>}
   */
  save(): Promise<OutputData>;

  /**
   * With `collaboration`: resolves when everything typed so far is in the copy
   * on this device. Await it before the page may be stopped, such as when a
   * phone app goes to the background. It does not wait for the server.
   * Rejects when the copy could not be written.
   *
   * Without `collaboration` there is no such copy, and it resolves at once.
   */
  flush(): Promise<void>;
}
