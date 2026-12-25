import { describe, expect, it, vi } from 'vitest';
import { bindLiveToolConfigFunctions, sameConfig, toolConfigOf } from '../src/live-tool-config.js';

type Tools = Record<string, { class: unknown; config: Record<string, unknown> }>;

class Tool {}

const bind = (tools: Tools, latest: () => Tools | undefined): Tools =>
  bindLiveToolConfigFunctions(tools, latest) as Tools;

describe('bindLiveToolConfigFunctions', () => {
  it('calls the latest function at the same path, with its this', () => {
    const latest: { tools: Tools } = { tools: { a: { class: Tool, config: { up: { file: () => 'one' } } } } };
    const bound = bind(latest.tools, () => latest.tools);
    const file = (bound.a.config.up as { file: () => string }).file;

    expect(file()).toBe('one');
    latest.tools = { a: { class: Tool, config: { up: { file: () => 'two' } } } };
    expect(file()).toBe('two');

    const self = vi.fn(function name(this: unknown) {
      return this;
    });

    latest.tools = { a: { class: Tool, config: { up: { file: self } } } };
    expect((bound.a.config.up as { file: () => unknown }).file()).toBe(bound.a.config.up);
  });

  it('falls back to the first function when the latest config drops it', () => {
    const tools: Tools = { a: { class: Tool, config: { fn: () => 'first' } } };
    const bound = bind(tools, () => ({ a: { class: Tool, config: {} } }));

    expect((bound.a.config.fn as () => string)()).toBe('first');
  });

  it('leaves tool classes, values and the source object alone', () => {
    const fn = (): void => undefined;
    const tools: Tools = { a: { class: Tool, config: { fn, max: 3 } } };
    const bound = bind(tools, () => tools);

    expect(bound.a.class).toBe(Tool);
    expect(bound.a.config.max).toBe(3);
    expect(tools.a.config.fn).toBe(fn);
  });

  it('keeps a class in the config constructible, with its statics', () => {
    class Client {
      public static version = 2;
      public name = 'client';
    }
    const tools: Tools = { a: { class: Tool, config: { Client } } };
    const Bound = bind(tools, () => tools).a.config.Client as typeof Client;

    expect(new Bound().name).toBe('client');
    expect(Bound.version).toBe(2);
  });

  it('keeps an old-style constructor function constructible', () => {
    const Legacy = function Legacy(this: { made: boolean }): void {
      this.made = true;
    } as unknown as new () => { made: boolean };
    const tools: Tools = { a: { class: Tool, config: { Legacy } } };
    const Bound = bind(tools, () => tools).a.config.Legacy as typeof Legacy;

    expect(new Bound().made).toBe(true);
  });

  it('keeps an object without functions as the same reference', () => {
    const ref = { current: 1 };
    const tools: Tools = { a: { class: Tool, config: { ref, fn: () => undefined } } };

    expect(bind(tools, () => tools).a.config.ref).toBe(ref);
  });

  it('keeps every use of one shared handler object live', () => {
    const uploader = { up: (): string => 'old' };
    const latest: { tools: Tools } = { tools: { a: { class: Tool, config: { one: uploader, two: uploader } } } };
    const bound = bind(latest.tools, () => latest.tools).a.config as Record<string, { up: () => string }>;
    const fresh = { up: (): string => 'new' };

    latest.tools = { a: { class: Tool, config: { one: fresh, two: fresh } } };

    expect(bound.one.up()).toBe('new');
    expect(bound.two.up()).toBe('new');
  });

  it('survives a config that points at itself', () => {
    const config: Record<string, unknown> = { fn: () => 'x' };

    config.self = config;

    expect(() => bind({ a: { class: Tool, config } }, () => undefined)).not.toThrow();
  });

  it('keeps a getter in the config live', () => {
    let locale = 'en';
    const tools: Tools = {
      a: {
        class: Tool,
        config: {
          fn: () => undefined,
          get locale() {
            return locale;
          },
        },
      },
    };
    const bound = bind(tools, () => tools);

    locale = 'fr';
    expect(bound.a.config.locale).toBe('fr');
  });
});

describe('sameConfig', () => {
  it('compares plain values by content', () => {
    expect(sameConfig({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameConfig({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameConfig({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameConfig([1], { 0: 1 })).toBe(false);
  });

  it('compares Sets, Maps, Dates, functions and instances by identity', () => {
    const set = new Set(['read']);

    expect(sameConfig({ set }, { set })).toBe(true);
    expect(sameConfig({ set }, { set: new Set(['write']) })).toBe(false);
    expect(sameConfig({ d: new Date(1) }, { d: new Date(2) })).toBe(false);
    expect(sameConfig({ f: () => 1 }, { f: () => 1 })).toBe(false);
  });

  it('does not overflow on cyclic configs', () => {
    const a: Record<string, unknown> = { x: 1 };
    const b: Record<string, unknown> = { x: 1 };

    a.self = a;
    b.self = b;

    expect(() => sameConfig(a, b)).not.toThrow();
  });
});

describe('options beside `class`', () => {
  const Tool = vi.fn();

  it('are live, and are found in either place', () => {
    const latest: { tools: Record<string, unknown> } = { tools: { a: { class: Tool, load: () => 1, menu: { pick: () => 1 } } } };
    const bound = bindLiveToolConfigFunctions(latest.tools, () => latest.tools) as {
      a: { class: unknown; load(): number; menu: { pick(): number } };
    };

    latest.tools = { a: { class: Tool, load: () => 2, config: { menu: { pick: () => 2 } } } };
    expect([bound.a.load(), bound.a.menu.pick()]).toEqual([2, 2]);
    expect(bound.a.class).toBe(Tool);
  });

  it('join `config`, and win over it, without the settings of Blok', () => {
    const entry = { class: Tool, toolbox: false, tunes: ['x'], shortcut: 'k', inlineToolbar: true, isInternal: true, x: 2, config: { x: 1, y: 1 } };

    expect(toolConfigOf(entry)).toEqual({ x: 2, y: 1 });
    expect(toolConfigOf(Tool)).toEqual({});
    expect(toolConfigOf(undefined)).toEqual({});
  });
});
