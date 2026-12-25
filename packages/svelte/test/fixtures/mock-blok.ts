import { vi } from 'vitest';
import type { Mock } from 'vitest';

type Handler = (payload?: unknown) => void;

/**
 * A stand-in for core with a ready promise the test controls. `destroy` deletes
 * every field, as the real one does: that is what breaks careless cleanups.
 */
export class MockBlok {
  /** Runs inside destroy, before the fields go: the place of core's final save. */
  public beforeDestroy: (() => void) | null = null;
  public config: Record<string, unknown>;
  public isReady: Promise<MockBlok>;
  public resolveReady: () => void = () => undefined;
  public rejectReady: () => void = () => undefined;
  public handlersByEvent = new Map<string, Set<Handler>>();
  public focus = vi.fn(() => true);
  public save = vi.fn(async () => ({ blocks: [] }));
  public confirmLeave = vi.fn(async () => false);
  public render: Mock<(data: unknown) => Promise<void>> = vi.fn(async () => undefined);
  public clear = vi.fn(async () => undefined);
  public readOnly = { set: vi.fn(async (state: boolean) => state), isEnabled: false };
  public theme = { set: vi.fn() };
  public contrast = { set: vi.fn() };
  public width = { set: vi.fn() };
  public placeholder = { set: vi.fn() };
  public toolbar = { setHidden: vi.fn(), setPosition: vi.fn() };
  public tools = { setInlineToolbar: vi.fn(), update: vi.fn() };
  public handlers = { set: vi.fn() };
  public tokens = { set: vi.fn() };
  public i18n = { update: vi.fn(async () => undefined) };
  public title = { mount: vi.fn() };
  public blocks = { scrollToBlock: vi.fn() };
  public on = vi.fn((event: string, handler: Handler) => {
    const set = this.handlersByEvent.get(event) ?? new Set();

    set.add(handler);
    this.handlersByEvent.set(event, set);
  });
  public off = vi.fn((event: string, handler: Handler) => {
    this.handlersByEvent.get(event)?.delete(handler);
  });
  public destroy: () => void;

  constructor(config: Record<string, unknown>) {
    this.config = config;
    this.isReady = new Promise((resolve, reject) => {
      this.resolveReady = () => resolve(this);
      this.rejectReady = () => reject(new Error('boot failed'));
    });
    this.isReady.catch(() => undefined);

    const record = { config, destroyed: 0 };

    bloks.records.push(record);
    bloks.instances.push(this);
    this.destroy = () => {
      record.destroyed += 1;
      this.beforeDestroy?.();
      for (const field of Object.keys(this)) {
        Reflect.deleteProperty(this, field);
      }
      Object.setPrototypeOf(this, null);
    };
  }

  public emit(event: string, payload?: unknown): void {
    this.handlersByEvent.get(event)?.forEach((handler) => handler(payload));
  }

  public static readyState = vi.fn(() => ({ ready: true }));
  public static subscribeReady = vi.fn(() => () => undefined);
}

export const bloks: {
  instances: MockBlok[];
  records: Array<{ config: Record<string, unknown>; destroyed: number }>;
} = { instances: [], records: [] };

/** The newest editor. Throws when there is none, so a test fails with a clear reason. */
export const lastBlok = (): MockBlok => {
  const blok = bloks.instances.at(-1);

  if (blok === undefined) {
    throw new Error('no editor was created');
  }

  return blok;
};

export const Breadcrumbs = class {};
export { MockBlok as Blok };
