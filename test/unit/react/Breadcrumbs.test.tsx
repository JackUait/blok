import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render as rtlRender, waitFor } from '@testing-library/react';
import type React from 'react';
import { StrictMode } from 'react';

import { Breadcrumbs } from '../../../packages/react/src/Breadcrumbs';
import type { PageSearchResult } from '@/types/tools/page';

const page = (id: string): PageSearchResult => ({ pageId: id, title: id });

const unmounts: Array<() => void> = [];

const render = (ui: React.ReactElement): ReturnType<typeof rtlRender> => {
  const result = rtlRender(ui);

  unmounts.push(result.unmount);

  return result;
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

describe('Breadcrumbs (React)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    unmounts.splice(0).forEach((unmount) => unmount());
    menus().forEach((menu) => menu.remove());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('draws the trail into its own div, passing div props through', () => {
    render(<Breadcrumbs data-testid="crumbs" className="top" trail={[page('Home'), page('Plans')]} />);

    expect(host().tagName).toBe('DIV');
    expect(host().className).toBe('top');
    expect(host().querySelector('nav[data-blok-interface="breadcrumbs"]')).not.toBeNull();
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
  });

  it('draws a new trail array without recreating the nav', () => {
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} />);
    const nav = host().querySelector('nav');

    rerender(<Breadcrumbs data-testid="crumbs" trail={[page('Home'), page('Ideas')]} />);

    expect(crumbTexts()).toEqual(['Home', 'Ideas']);
    expect(host().querySelector('nav')).toBe(nav);
  });

  it('draws a trail array that was edited in place', () => {
    const trail = [page('Home')];
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={trail} />);

    trail.push(page('Ideas'));
    rerender(<Breadcrumbs data-testid="crumbs" trail={trail} />);
    expect(crumbTexts()).toEqual(['Home', 'Ideas']);

    trail[1].title = 'Plans';
    rerender(<Breadcrumbs data-testid="crumbs" trail={trail} />);
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
  });

  it('draws a new array whose page objects were renamed in place', () => {
    class PageModel implements PageSearchResult {
      public pageId = 'home';
      public title = 'Home';
    }
    const model = new PageModel();
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={[model]} />);

    model.title = 'Start';
    rerender(<Breadcrumbs data-testid="crumbs" trail={[model]} />);

    expect(crumbTexts()).toEqual(['Start']);
  });

  it('draws pages that point back at their parent', () => {
    const home = { ...page('Home'), children: [] as PageSearchResult[] };
    const plans = { ...page('Plans'), parent: home };

    home.children.push(plans);
    render(<Breadcrumbs data-testid="crumbs" trail={[home, plans]} />);

    expect(crumbTexts()).toEqual(['Home', 'Plans']);
  });

  it('reads a function trail once on mount', async () => {
    const trail = vi.fn(() => [page('Home')]);

    render(<Breadcrumbs data-testid="crumbs" trail={trail} />);

    await waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    expect(trail).toHaveBeenCalledTimes(1);
  });

  it('reads the new function when the trail function changes', async () => {
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={() => [page('Home')]} />);

    await waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    rerender(<Breadcrumbs data-testid="crumbs" trail={async () => [page('Home'), page('Plans')]} />);

    await waitFor(() => expect(crumbTexts()).toEqual(['Home', 'Plans']));
  });

  it('switches between an array and a function trail', async () => {
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} />);

    rerender(<Breadcrumbs data-testid="crumbs" trail={() => [page('Notes')]} />);
    await waitFor(() => expect(crumbTexts()).toEqual(['Notes']));
    rerender(<Breadcrumbs data-testid="crumbs" trail={[page('Archive')]} />);

    expect(crumbTexts()).toEqual(['Archive']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the look changes', () => {
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} />);

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('bar');
    rerender(<Breadcrumbs data-testid="crumbs" trail={[page('Home'), page('Plans')]} look="block" />);

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('block');
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the label changes', () => {
    const { rerender } = render(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} label="Private" />);
    const nav = host().querySelector('nav');

    rerender(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} label="Team" />);

    expect(host().querySelector('nav')).not.toBe(nav);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('uses the latest page hooks without recreating the bar', () => {
    const { rerender } = render(
      <Breadcrumbs data-testid="crumbs" trail={[page('Home')]} pages={{ href: (id) => `/a/${id}` }} />
    );
    const nav = host().querySelector('nav');

    rerender(<Breadcrumbs data-testid="crumbs" trail={[page('Home'), page('Plans')]} pages={{ href: (id) => `/b/${id}` }} />);

    expect(host().querySelector('nav')).toBe(nav);
    expect(host().querySelector('[data-blok-crumb-page="Home"]')?.getAttribute('href')).toBe('/b/Home');
  });

  it('opens the sibling menu on hover when pages.children is set', async () => {
    const children = vi.fn(async () => [page('Home'), page('Notes')]);

    render(<Breadcrumbs data-testid="crumbs" trail={[page('Home'), page('Plans')]} pages={{ children }} />);
    host().querySelector('[data-blok-crumb-page="Home"]')?.dispatchEvent(new PointerEvent('pointerenter'));

    await waitFor(() => expect(menus()).toHaveLength(1));
    expect(children).toHaveBeenCalledWith(null);
  });

  it('removes the bar on unmount', () => {
    const { unmount } = render(<Breadcrumbs data-testid="crumbs" trail={[page('Home')]} />);
    const nav = document.querySelector('nav');

    unmount();

    expect(nav?.isConnected).toBe(false);
    expect(document.querySelector('nav')).toBeNull();
  });

  it('keeps one bar under StrictMode', () => {
    render(
      <StrictMode>
        <Breadcrumbs data-testid="crumbs" trail={[page('Home')]} />
      </StrictMode>
    );

    expect(host().querySelectorAll('nav')).toHaveLength(1);
    expect(crumbTexts()).toEqual(['Home']);
  });
});
