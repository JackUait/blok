import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { Slices } from '../../../utils/slices';

/**
 * InlineLifecycleManager coordinates initialization with retry logic.
 *
 * Responsibilities:
 * - Schedule initialization for when the page is idle
 * - Retry if UI wrapper not ready
 * - Mark as initialized
 * - Guard against duplicate scheduling
 */
export class InlineLifecycleManager {
  /**
   * Getter function to access Blok modules dynamically
   */
  private getBlok: () => BlokModules;

  /**
   * Callback to initialize the toolbar
   */
  private initialize: () => void;

  /**
   * Tracks whether inline toolbar DOM and shortcuts are initialized
   */
  private initialized = false;

  /**
   * Ensures we don't schedule multiple initialization attempts simultaneously
   */
  private initializationScheduled = false;

  /** Set by destroy(). An editor whose start failed never gets a UI wrapper, so the retry would run forever. */
  private destroyed = false;

  /** Set when the start failed: no module gets ready after that, so waiting is over. */
  private retriesStopped = false;

  constructor(
    getBlok: () => BlokModules,
    initialize: () => void,
    private readonly setup: Pick<Slices, 'add'>
  ) {
    this.getBlok = getBlok;
    this.initialize = initialize;
  }

  /**
   * Check if initialized
   */
  public get isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Mark as initialized
   */
  public markInitialized(): void {
    this.initialized = true;
  }

  /**
   * Check if scheduling is in progress
   */
  public get isScheduled(): boolean {
    return this.initializationScheduled;
  }

  /**
   * Stop retrying
   */
  public destroy(): void {
    this.destroyed = true;
  }

  /**
   * Let a try that is already queued run, and queue no more
   */
  public stopRetries(): void {
    this.retriesStopped = true;
  }

  /**
   * Schedule initialization with retry
   */
  public schedule(): void {
    if (this.destroyed || this.retriesStopped || this.initialized || this.initializationScheduled) {
      return;
    }

    this.initializationScheduled = true;

    const callback = (): void => {
      this.initializationScheduled = false;
      this.doInitialize();
    };

    const scheduleWithTimeout = (): void => {
      if (this.destroyed) {
        return;
      }

      if (typeof window !== 'undefined') {
        window.setTimeout(callback, 0);
      } else {
        // The flag stays set during this one try, so it cannot call itself forever.
        this.doInitialize();
        this.initializationScheduled = false;
      }
    };

    if (typeof window !== 'undefined') {
      this.setup.add(scheduleWithTimeout);
    } else {
      scheduleWithTimeout();
    }
  }

  /**
   * Ensures toolbar DOM and shortcuts are created
   */
  private doInitialize(): void {
    if (this.destroyed || this.initialized) {
      return;
    }

    /**
     * Guard against race condition: the deferred callback from schedule()
     * can fire before UI module has created its wrapper element.
     * If UI isn't ready yet, reschedule and try again.
     */
    const { UI } = this.getBlok();

    if (UI?.nodes?.wrapper === undefined) {
      this.schedule();

      return;
    }

    this.initialize();
    this.initialized = true;
  }
}
