/** `tools` that change on a live editor: config functions, config values and the toolbox setting. */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, BlockAPI } from '@/types';
import type { BlockToolConstructorOptions } from '@/types/tools';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from '../../../packages/angular/src/block-context';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { createAngularBlock } from '../../../packages/angular/src/createAngularBlock';
import type { BlokAngularConfig } from '../../../packages/angular/src/types';

type Tools = NonNullable<BlokAngularConfig['tools']>;
type LimitConfig = { max: number; onLimit: () => string };

const renders = { count: 0 };

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ text() }}`,
})
class LimitComponent {
  private readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<unknown, LimitConfig>;

  text(): string {
    renders.count += 1;

    return `${this.ctx.config().max}:${this.ctx.config().onLimit?.() ?? ''}`;
  }
}

const Limit = createAngularBlock({ type: 'limit', propSchema: {}, component: LimitComponent });

class VanillaTool {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [recreateKey]="key"></blok-editor>`,
})
class ComponentHost {
  key = 1;
  tools: Tools = {};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="{ tools: tools }" [recreateKey]="key"></div>`,
})
class DirectiveHost {
  key = 1;
  tools: Tools = {};
}

type Host = ComponentHost | DirectiveHost;

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const mount = async (type: new () => Host, tools: unknown, ready = true): Promise<ComponentFixture<Host>> => {
  const fixture = TestBed.createComponent<Host>(type);

  fixture.componentInstance.tools = tools as Tools;
  await settle(fixture);
  if (ready) {
    blokRegistry.last.resolveReady();
    await settle(fixture);
  }

  return fixture;
};

const setTools = async (fixture: ComponentFixture<Host>, tools: unknown): Promise<void> => {
  fixture.componentInstance.tools = tools as Tools;
  await settle(fixture);
};

type BuiltTool = { class: unknown; config: Record<string, unknown>; [key: string]: unknown };

const builtTool = (name: string, editor = blokRegistry.last): BuiltTool =>
  (editor.config.tools as Record<string, BuiltTool>)[name];

/** Builds a block the way core does: with the config the editor was built from. */
const renderLimit = (id = 'b1'): HTMLElement => {
  const options: BlockToolConstructorOptions = {
    data: {},
    block: { id, getChildren: () => [], dispatchChange: vi.fn() } as unknown as BlockAPI,
    api: { blocks: {} } as unknown as API,
    readOnly: false,
    config: builtTool('limit').config,
  };

  return new Limit(options).render();
};

beforeEach(() => {
  vi.clearAllMocks();
  blokRegistry.reset();
  renders.count = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([['<blok-editor>', ComponentHost], ['[blokContent]', DirectiveHost]])('tools on %s', (_name, type) => {
  it('calls the latest function of a tool config, at any depth', async () => {
    const tools = (answer: string): unknown => ({
      vanilla: { class: VanillaTool, config: { upload: () => answer, nested: { list: [{ run: () => answer }] } } },
    });
    const fixture = await mount(type, tools('old'));
    const { config } = builtTool('vanilla');
    const upload = config.upload as () => string;
    const nested = config.nested as { list: Array<{ run: () => string }> };

    await setTools(fixture, tools('new'));

    expect(upload()).toBe('new');
    expect(nested.list[0].run()).toBe('new');
    expect(blokRegistry.instances).toHaveLength(1);
  });

  it('calls the latest function given beside `class`', async () => {
    const tools = (answer: string): unknown => ({ vanilla: { class: VanillaTool, upload: () => answer } });
    const fixture = await mount(type, tools('old'));
    const upload = builtTool('vanilla').upload as () => string;

    await setTools(fixture, tools('new'));

    expect(upload()).toBe('new');
  });

  it('keeps a class in a tool config usable', async () => {
    class Client {
      static readonly kind = 'client';
      constructor(readonly url: string) {}
    }
    await mount(type, { vanilla: { class: VanillaTool, config: { Client } } });
    const Passed = builtTool('vanilla').config.Client as typeof Client;
    const made = new Passed('/api');

    expect(made).toBeInstanceOf(Client);
    expect(made.url).toBe('/api');
    expect(Passed.kind).toBe('client');
  });

  it('leaves the config of the host alone', async () => {
    const config = { upload: () => 'x' };
    const { upload } = config;

    await mount(type, { vanilla: { class: VanillaTool, config } });

    expect(config).toEqual({ upload });
    expect(config.upload).toBe(upload);
  });

  it('shows a changed config value in a mounted block, and in one built later', async () => {
    const tools = (max: number): unknown => ({ limit: { class: Limit, config: { max, onLimit: () => `at ${max}` } } });
    const fixture = await mount(type, tools(1));
    const mounted = renderLimit();

    expect(mounted.textContent).toBe('1:at 1');
    await setTools(fixture, tools(2));

    expect(mounted.textContent).toBe('2:at 2');
    expect(renderLimit('b2').textContent).toBe('2:at 2');
  });

  it('shows a value that changed before the editor was ready', async () => {
    const tools = (max: number): unknown => ({ limit: { class: Limit, config: { max } } });
    const fixture = await mount(type, tools(1), false);
    const mounted = renderLimit();

    await setTools(fixture, tools(2));

    expect(mounted.textContent).toBe('2:');
  });

  it('does not draw a block again for a new object with the same values', async () => {
    const tools = (): unknown => ({ limit: { class: Limit, config: { max: 1, onLimit: () => '' } } });
    const fixture = await mount(type, tools());

    renderLimit();
    await settle(fixture);
    const before = renders.count;

    await setTools(fixture, tools());

    expect(renders.count).toBe(before);
  });

  it('applies a changed toolbox setting once, and takes it back', async () => {
    const tools = (toolbox?: unknown): unknown => ({
      vanilla: { class: VanillaTool, ...(toolbox === undefined ? {} : { toolbox }) },
    });
    const fixture = await mount(type, tools());

    await setTools(fixture, tools(false));
    await setTools(fixture, tools(false));
    await setTools(fixture, tools({ title: 'Note' }));
    await setTools(fixture, tools({ title: 'Note' }));
    await setTools(fixture, tools());

    expect(blokRegistry.last.tools.update.mock.calls).toEqual([
      ['vanilla', { toolbox: false }],
      ['vanilla', { toolbox: { title: 'Note' } }],
      ['vanilla', { toolbox: undefined }],
    ]);
  });

  it('applies a toolbox setting that changed while the editor started', async () => {
    const fixture = await mount(type, { vanilla: { class: VanillaTool } }, false);

    await setTools(fixture, { vanilla: { class: VanillaTool, toolbox: false } });
    expect(blokRegistry.last.tools.update).not.toHaveBeenCalled();
    blokRegistry.last.resolveReady();
    await settle(fixture);

    expect(blokRegistry.last.tools.update.mock.calls).toEqual([['vanilla', { toolbox: false }]]);
  });

  it('ignores a tool the editor was built without', async () => {
    const fixture = await mount(type, { vanilla: { class: VanillaTool } });

    await setTools(fixture, { vanilla: { class: VanillaTool }, other: { class: VanillaTool, toolbox: false } });

    expect(blokRegistry.last.tools.update).not.toHaveBeenCalled();
  });

  it('a replaced editor keeps the functions of its own tools', async () => {
    const tools = (answer: string): unknown => ({ vanilla: { class: VanillaTool, config: { upload: () => answer } } });
    const fixture = await mount(type, tools('first'));
    const first = builtTool('vanilla').config.upload as () => string;

    fixture.componentInstance.key = 2;
    await setTools(fixture, tools('second'));
    const second = builtTool('vanilla').config.upload as () => string;

    expect(blokRegistry.instances).toHaveLength(2);
    expect([first(), second()]).toEqual(['first', 'second']);
  });
});
