import { ChangeDetectionStrategy, Component, PLATFORM_ID } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BreadcrumbsOptions } from '@/types';
import type { PageSearchResult } from '@/types/tools/page';
import { BreadcrumbsComponent } from '../../../packages/angular/src/breadcrumbs.component';

const page = (id: string): PageSearchResult => ({ pageId: id, title: id });

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BreadcrumbsComponent],
  template: `@if (show) {
      <blok-breadcrumbs
        data-testid="crumbs"
        [trail]="trail"
        [pages]="pages"
        [navigator]="navigator"
        [label]="label"
        [look]="look"
      ></blok-breadcrumbs>
    }`,
})
class Host {
  show = true;
  trail: BreadcrumbsOptions['trail'] = [page('Home'), page('Plans')];
  pages: BreadcrumbsOptions['pages'] = undefined;
  navigator: boolean | undefined = undefined;
  label: string | undefined = undefined;
  look: BreadcrumbsOptions['look'] = undefined;
}

const fixtures: Array<ComponentFixture<unknown>> = [];

const mountHost = (setup: (host: Host) => void = () => undefined): ComponentFixture<Host> => {
  const fixture = TestBed.createComponent(Host);

  fixtures.push(fixture);
  setup(fixture.componentInstance);
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  fixture.detectChanges();

  return fixture;
};

const host = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-testid="crumbs"]');

  if (found === null) {
    throw new Error('no crumbs host');
  }

  return found;
};

const crumbTexts = (): string[] =>
  Array.from(host().querySelectorAll('[data-blok-crumb]')).map((crumb) => crumb.textContent ?? '');

const menus = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-page-menu]'));

describe('BreadcrumbsComponent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    fixtures.splice(0).forEach((fixture) => fixture.destroy());
    menus().forEach((menu) => menu.remove());
    vi.restoreAllMocks();
  });

  it('draws the trail into its host element', () => {
    mountHost();

    expect(host().tagName).toBe('BLOK-BREADCRUMBS');
    expect(host().querySelector('nav[data-blok-interface="breadcrumbs"]')).not.toBeNull();
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
  });

  it('draws a new trail array without recreating the nav', () => {
    const fixture = mountHost();
    const nav = host().querySelector('nav');

    fixture.componentInstance.trail = [page('Home'), page('Ideas')];
    fixture.detectChanges();

    expect(crumbTexts()).toEqual(['Home', 'Ideas']);
    expect(host().querySelector('nav')).toBe(nav);
  });

  it('draws a trail array edited in place', () => {
    const trail = [page('Home'), page('Plans')];
    const fixture = mountHost((h) => {
      h.trail = trail;
    });

    trail.push(page('Ideas'));
    fixture.detectChanges();
    expect(crumbTexts()).toEqual(['Home', 'Plans', 'Ideas']);

    trail[0].title = 'Start';
    fixture.detectChanges();
    expect(crumbTexts()).toEqual(['Start', 'Plans', 'Ideas']);
  });

  it('does not draw an unchanged trail again', () => {
    const fixture = mountHost();
    const crumb = host().querySelector('[data-blok-crumb]');

    fixture.componentInstance.pages = undefined;
    fixture.detectChanges();

    expect(host().querySelector('[data-blok-crumb]')).toBe(crumb);
  });

  it('draws a new array with the same pages, so changed links show', () => {
    const base = { path: '/a' };
    const fixture = mountHost((h) => {
      h.pages = { href: (id) => `${base.path}/${id}` };
    });

    base.path = '/b';
    fixture.componentInstance.trail = [page('Home'), page('Plans')];
    fixture.detectChanges();

    expect(host().querySelector('[data-blok-crumb-page="Home"]')?.getAttribute('href')).toBe('/b/Home');
  });

  it('takes pages that point back at each other', () => {
    interface TreePage extends PageSearchResult {
      parent?: TreePage;
      children: TreePage[];
    }
    const home: TreePage = { ...page('Home'), children: [] };
    const plans: TreePage = { ...page('Plans'), parent: home, children: [] };

    home.children.push(plans);
    const fixture = mountHost((h) => {
      h.trail = [home, plans];
    });

    expect(crumbTexts()).toEqual(['Home', 'Plans']);
    plans.title = 'Ideas';
    fixture.detectChanges();
    expect(crumbTexts()).toEqual(['Home', 'Ideas']);
  });

  it('draws a class instance and its icon edited in place', () => {
    class PageModel implements PageSearchResult {
      public icon = { type: 'emoji' as const, value: 'A' };
      readonly #name = { value: 'Home' };

      public constructor(public readonly pageId: string) {}

      public get title(): string {
        return this.#name.value;
      }

      public rename(value: string): void {
        this.#name.value = value;
      }
    }
    const home = new PageModel('Home');
    const fixture = mountHost((h) => {
      h.trail = [home];
    });

    home.rename('Start');
    fixture.detectChanges();
    expect(crumbTexts()).toEqual(['AStart']);

    home.icon.value = 'B';
    fixture.detectChanges();
    expect(crumbTexts()).toEqual(['BStart']);
  });

  it('reads a function trail once on mount', async () => {
    const trail = vi.fn(() => [page('Home')]);

    mountHost((h) => {
      h.trail = trail;
    });

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    expect(trail).toHaveBeenCalledTimes(1);
  });

  it('reads the new function when the trail function changes', async () => {
    const fixture = mountHost((h) => {
      h.trail = () => [page('Home')];
    });

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    fixture.componentInstance.trail = async () => [page('Home'), page('Plans')];
    fixture.detectChanges();

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home', 'Plans']));
  });

  it('switches between an array and a function trail', async () => {
    const fixture = mountHost();

    fixture.componentInstance.trail = () => [page('Notes')];
    fixture.detectChanges();
    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Notes']));
    fixture.componentInstance.trail = [page('Archive')];
    fixture.detectChanges();

    expect(crumbTexts()).toEqual(['Archive']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the look changes, keeping the current trail', () => {
    const fixture = mountHost();

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('bar');
    fixture.componentInstance.look = 'block';
    fixture.componentInstance.trail = [page('Home'), page('Ideas')];
    fixture.detectChanges();

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('block');
    expect(crumbTexts()).toEqual(['Home', 'Ideas']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the label changes', () => {
    const fixture = mountHost((h) => {
      h.label = 'Private';
    });
    const nav = host().querySelector('nav');

    fixture.componentInstance.label = 'Team';
    fixture.detectChanges();

    expect(host().querySelector('nav')).not.toBe(nav);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('uses the latest page hooks without recreating the bar', () => {
    const fixture = mountHost((h) => {
      h.pages = { href: (id) => `/a/${id}` };
    });
    const nav = host().querySelector('nav');

    fixture.componentInstance.pages = { href: (id) => `/b/${id}` };
    fixture.componentInstance.trail = [page('Home'), page('Ideas')];
    fixture.detectChanges();

    expect(host().querySelector('nav')).toBe(nav);
    expect(host().querySelector('[data-blok-crumb-page="Home"]')?.getAttribute('href')).toBe('/b/Home');
  });

  it('opens the sibling menu on hover when pages.children is set', async () => {
    const children = vi.fn(async () => [page('Home'), page('Notes')]);

    mountHost((h) => {
      h.pages = { children };
    });
    host().querySelector('[data-blok-crumb-page="Home"]')?.dispatchEvent(new PointerEvent('pointerenter'));

    await vi.waitFor(() => expect(menus()).toHaveLength(1));
    expect(children).toHaveBeenCalledWith(null);
  });

  it('removes the bar when destroyed', () => {
    const fixture = mountHost();
    const nav = document.querySelector('nav');

    fixture.componentInstance.show = false;
    fixture.detectChanges();

    expect(nav?.isConnected).toBe(false);
    expect(document.querySelector('nav')).toBeNull();
  });

  it('draws nothing and reads no trail on the server', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const trail = vi.fn(() => [page('Home')]);

    mountHost((h) => {
      h.trail = trail;
    });

    expect(host().childNodes).toHaveLength(0);
    expect(trail).not.toHaveBeenCalled();
  });
});
