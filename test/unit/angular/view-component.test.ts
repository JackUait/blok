/** `viewComponent`: another component draws the block while the editor is read-only. */
import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EnvironmentInjector,
  ErrorHandler,
  ViewChild,
  inject,
  type AfterViewInit,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, BlockAPI } from '@/types';
import type { BlockToolConstructorOptions } from '@/types/tools';
import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from '../../../packages/angular/src/block-context';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  createBlockPortalRegistry,
  type BlockPortalRegistry,
} from '../../../packages/angular/src/block-portal-registry';
import { createAngularBlock } from '../../../packages/angular/src/createAngularBlock';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<i #anchor class="edit">{{ ctx.data().text }}</i><div #slot></div>`,
})
class EditComponent implements AfterViewInit {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ text: string }>;
  @ViewChild('slot') private slot!: ElementRef<HTMLElement>;
  @ViewChild('anchor') private anchor!: ElementRef<HTMLElement>;

  ngAfterViewInit(): void {
    this.ctx.mountChildren(this.slot.nativeElement, () => ({ 'data-mode': 'edit' }));
    this.ctx.setToolbarAnchor(this.anchor.nativeElement);
  }
}

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<b class="view">{{ ctx.data().text }}</b><section #slot></section>`,
})
class ViewComponent implements AfterViewInit {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ text: string }>;
  @ViewChild('slot') private slot!: ElementRef<HTMLElement>;

  ngAfterViewInit(): void {
    this.ctx.mountChildren(this.slot.nativeElement, () => ({ 'data-mode': 'view' }));
  }
}

const childHolder = document.createElement('div');
const child = { id: 'c1', holder: childHolder } as unknown as BlockAPI;
const block = { id: 'b1', dispatchChange: vi.fn(), getChildren: () => [child] } as unknown as BlockAPI;
const api = {
  blocks: { isPointerDragActive: false, getChildren: () => [] },
  events: { emit: vi.fn() },
} as unknown as API;

const setup = (readOnly: boolean): {
  registry: BlockPortalRegistry;
  tool: InstanceType<ReturnType<typeof createAngularBlock>>;
  host: HTMLElement;
} => {
  const registry = createBlockPortalRegistry(
    TestBed.inject(EnvironmentInjector),
    TestBed.inject(ApplicationRef),
    TestBed.inject(ErrorHandler)
  );
  const Tool = createAngularBlock({
    type: 'box',
    propSchema: { text: { default: '' } },
    component: EditComponent,
    viewComponent: ViewComponent,
  });
  const options: BlockToolConstructorOptions = {
    data: { text: 'Hi' },
    block,
    api,
    readOnly,
    config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
  };
  const tool = new Tool(options);
  const host = tool.render();

  document.body.appendChild(host);
  tool.rendered();

  return { registry, tool, host };
};

describe('viewComponent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    childHolder.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('draws the block when the editor starts read-only', () => {
    const { host, registry } = setup(true);

    expect(host.querySelector('.view')?.textContent).toBe('Hi');
    expect(host.querySelector('.edit')).toBeNull();
    registry.destroyAll();
  });

  it('replaces the component on a switch and brings it back, with the data of now', async () => {
    const { host, registry, tool } = setup(false);

    expect(host.querySelector('.edit')?.textContent).toBe('Hi');
    tool.setReadOnly(true);
    expect(host.querySelector('.edit')).toBeNull();
    await tool.setData({ text: 'New' });
    expect(host.querySelector('.view')?.textContent).toBe('New');

    tool.setReadOnly(false);
    expect(host.querySelector('.view')).toBeNull();
    expect(host.querySelector('.edit')?.textContent).toBe('New');
    registry.destroyAll();
  });

  it('moves the child blocks into the slot of the component on screen', () => {
    const { host, registry, tool } = setup(false);

    expect(childHolder.parentElement).toBe(host.querySelector('div[data-blok-nested-blocks]'));
    tool.setReadOnly(true);
    expect(childHolder.parentElement).toBe(host.querySelector('section'));
    expect(childHolder.getAttribute('data-mode')).toBe('view');
    tool.setReadOnly(false);
    expect(childHolder.parentElement).toBe(host.querySelector('div[data-blok-nested-blocks]'));
    expect(childHolder.getAttribute('data-mode')).toBe('edit');
    registry.destroyAll();
  });

  it('stays in the page through a switch', () => {
    const { host, registry, tool } = setup(false);

    tool.setReadOnly(true);
    expect(host.isConnected).toBe(true);
    tool.setReadOnly(false);
    expect(host.isConnected).toBe(true);

    tool.destroy();
    expect(host.childNodes).toHaveLength(0);
    registry.destroyAll();
  });

  it('forgets the toolbar anchor of the component that left', () => {
    const { host, registry, tool } = setup(false);

    expect(tool.getToolbarAnchorElement()).toBe(host.querySelector('.edit'));
    tool.setReadOnly(true);
    expect(tool.getToolbarAnchorElement()).toBeUndefined();
    registry.destroyAll();
  });
});
