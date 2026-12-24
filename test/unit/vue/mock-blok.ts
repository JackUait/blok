import { vi } from 'vitest';

/**
 * Mock for `../../../src/blok` shared by the Vue adapter unit tests.
 *
 * `isReady` is a Promise that stays PENDING until the test calls
 * `resolveReady()` — so the "null until ready, instance after" contract and the
 * stale-instance guard are exercised against genuine async timing. Each
 * constructed instance is recorded in `blokRegistry` (`.last`, `.instances`).
 *
 * Use from a test via:
 *   vi.mock('../../../src/blok', async () => await import('./mock-blok'));
 *   import { blokRegistry } from './mock-blok';
 */

export interface MockBlokInstance {
  config: Record<string, unknown>;
  isReady: Promise<MockBlokInstance>;
  resolveReady: () => void;
  rejectReady: (error?: unknown) => void;
  destroy: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  confirmLeave: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
  readOnly: { set: ReturnType<typeof vi.fn>; togglesInPlace: true; isEnabled: boolean };
  theme: { set: ReturnType<typeof vi.fn> };
  contrast: { set: ReturnType<typeof vi.fn> };
  width: { set: ReturnType<typeof vi.fn> };
  placeholder: { set: ReturnType<typeof vi.fn> };
  toolbar: { setHidden: ReturnType<typeof vi.fn>; setPosition: ReturnType<typeof vi.fn> };
  tools: { setInlineToolbar: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  handlers: { set: ReturnType<typeof vi.fn> };
  tokens: { set: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  i18n: { update: ReturnType<typeof vi.fn> };
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
}

class MockBlok implements MockBlokInstance {
  public config: Record<string, unknown>;
  public isReady: Promise<MockBlokInstance>;
  public resolveReady!: () => void;
  public rejectReady!: (error?: unknown) => void;
  public destroy = vi.fn();
  public focus = vi.fn().mockReturnValue(true);
  public save = vi.fn().mockResolvedValue({ time: 0, blocks: [], version: '0' });
  public confirmLeave = vi.fn().mockResolvedValue(false);
  public render = vi.fn().mockResolvedValue(undefined);
  public clear = vi.fn().mockResolvedValue(undefined);
  public readOnly = { set: vi.fn().mockResolvedValue(false), togglesInPlace: true as const, isEnabled: false };
  public theme = { set: vi.fn() };
  public contrast = { set: vi.fn() };
  public width = { set: vi.fn() };
  public placeholder = { set: vi.fn() };
  public toolbar = { setHidden: vi.fn(), setPosition: vi.fn() };
  public tools = { setInlineToolbar: vi.fn(), update: vi.fn() };
  public handlers = { set: vi.fn() };

  public tokens = { set: vi.fn(), get: vi.fn().mockReturnValue({}) };
  public i18n = { update: vi.fn().mockResolvedValue(undefined) };
  public on = vi.fn();
  public off = vi.fn();

  constructor(config: Record<string, unknown>) {
    this.config = config;
    this.isReady = new Promise<MockBlokInstance>((resolve, reject) => {
      this.resolveReady = (): void => resolve(this);
      this.rejectReady = (error?: unknown): void => reject(error ?? new Error('init failed'));
    });
    // Swallow unhandled rejections for tests that reject without awaiting.
    this.isReady.catch(() => undefined);
    // Core's destroy deletes every field, so a late call on a dead editor throws.
    this.destroy.mockImplementation(() => {
      Reflect.deleteProperty(this, 'on');
      Reflect.deleteProperty(this, 'off');
    });
    blokRegistry.instances.push(this);
  }
}

export const blokRegistry = {
  instances: [] as MockBlok[],
  get last(): MockBlok | undefined {
    return this.instances.at(-1);
  },
  reset(): void {
    this.instances = [];
  },
};

/** The newest editor, or a clear failure when none was built. */
export const lastBlok = (): MockBlok => {
  const instance = blokRegistry.last;

  if (instance === undefined) {
    throw new Error('no editor was constructed');
  }

  return instance;
};

export { MockBlok as Blok };
