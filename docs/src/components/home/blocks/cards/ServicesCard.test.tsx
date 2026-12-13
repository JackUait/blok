import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { EMBED_SERVICES as REGISTRY, matchEmbedService } from '../../../../../../src/shared/embed-registry';
import { I18nProvider } from '../../../../contexts/I18nContext';
import { EMBED_SERVICES } from '../../embed-services';
import { ServicesCard } from './ServicesCard';

const TOTAL = new Set(Object.values(REGISTRY).map((service) => service.title)).size;
const bare = (url: string | undefined) => (url ?? '').replace(/^https?:\/\/(www\.)?/, '');
const countOf = (type: string) => EMBED_SERVICES.filter((service) => REGISTRY[service.key].type === type).length;

const renderCard = () =>
  render(
    <I18nProvider>
      <ServicesCard />
    </I18nProvider>,
  );

const sheetOf = (container: HTMLElement) => {
  const sheet = container.querySelector<HTMLElement>('.es');

  if (!sheet) {
    throw new Error('no sheet');
  }

  return sheet;
};
const shownTiles = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.ec-t:not(.off)')];
const kindButton = (name: RegExp) => within(screen.getByRole('group', { name: 'Kind of service' })).getByRole('button', { name });

describe('ServicesCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the slide’s own root as a green block', () => {
    const { container } = renderCard();
    const root = container.firstElementChild;

    expect(root).toHaveClass('tile', 'nc', 'slide', 'ec', 'ec-kind');
    expect(root).toHaveAttribute('data-toy', 'green');
  });

  it('shows how many services the real registry embeds, with the caption', () => {
    const { container } = renderCard();

    expect(container.querySelector('.ec-num')).toHaveAttribute('aria-label', String(TOTAL));
    expect(container.querySelector('.ec-n')).toHaveTextContent(String(TOTAL));
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('services that embed from a pasted link');
  });

  it('offers All and every kind with its count, the most common first', () => {
    renderCard();

    const buttons = within(screen.getByRole('group', { name: 'Kind of service' })).getAllByRole('button');

    expect(buttons[0]).toHaveTextContent(`All ${TOTAL}`);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveTextContent(`Video ${countOf('video')}`);
    expect(kindButton(/^Audio/)).toHaveTextContent(`Audio ${countOf('audio')}`);
    expect(kindButton(/^Calendars/)).toHaveTextContent(`Calendars ${countOf('calendar')}`);

    const counts = buttons.slice(1).map((button) => Number(button.dataset.n));

    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(TOTAL);
  });

  it('makes every service a button with its name', () => {
    renderCard();

    const wall = screen.getByRole('group', { name: `${TOTAL} services` });

    expect(within(wall).getAllByRole('button')).toHaveLength(TOTAL);
    expect(within(wall).getByRole('button', { name: 'YouTube' })).toBeInTheDocument();
    expect(within(wall).getByRole('button', { name: 'X (Twitter)' })).toBeInTheDocument();
  });

  it('shows ARTE, Our World in Data and GeoGebra as a letter on a plain plate', () => {
    renderCard();

    for (const title of ['ARTE', 'Our World in Data', 'GeoGebra']) {
      const tile = screen.getByRole('button', { name: title });
      const plate = tile.querySelector<HTMLElement>('.app');

      expect(plate?.querySelector('img'), title).toBeNull();
      expect(plate?.querySelector('path'), title).toBeNull();
      expect(plate?.querySelector('svg.ec-letter text'), title).toHaveTextContent(title.charAt(0));
      expect(plate?.style.background, title).toBe('rgb(255, 255, 255)');
    }

    expect(screen.getByRole('button', { name: 'YouTube' }).querySelector('.app path')).not.toBeNull();
  });

  it('keeps only the services of a pressed kind and counts them in the big number', async () => {
    const { container } = renderCard();

    fireEvent.click(kindButton(/^Video/));

    const video = countOf('video');

    expect(kindButton(/^Video/)).toHaveAttribute('aria-pressed', 'true');
    expect(kindButton(/^All/)).toHaveAttribute('aria-pressed', 'false');
    expect(shownTiles(container)).toHaveLength(video);
    expect(shownTiles(container).every((tile) => tile.dataset.k === 'video')).toBe(true);
    expect(container.querySelector('.ec-num')).toHaveAttribute('aria-label', String(video));
    expect(container.querySelector('.ec-num')).toHaveTextContent(String(video));
    await waitFor(() => expect(container.querySelector('.ec-kw')).toHaveTextContent('video'));
    expect(container.querySelector('.ec-kw')).not.toHaveClass('out');
    expect(screen.getByRole('button', { name: 'Spotify' })).toHaveAttribute('tabindex', '-1');

    fireEvent.click(kindButton(/^All/));

    expect(shownTiles(container)).toHaveLength(TOTAL);
    expect(container.querySelector('.ec-num')).toHaveAttribute('aria-label', String(TOTAL));
    await waitFor(() => expect(container.querySelector('.ec-kw')).toHaveClass('out'));
  });

  it('names the icons and words the caption for a kind of one', async () => {
    const { container } = renderCard();

    expect(countOf('calendar')).toBe(1);
    fireEvent.click(kindButton(/^Calendars/));

    expect(shownTiles(container).map((tile) => tile.dataset.n)).toEqual(['Calendly']);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('service that embeds from a pasted link');
    expect(container.querySelector('.ec-wall')).toHaveClass('named');
    await waitFor(() => expect(container.querySelector('.ec-kw')).toHaveTextContent('calendar'));
  });

  it('says the name of the service under the pointer or the focus', () => {
    const { container } = renderCard();
    const say = container.querySelector('.ec-say');

    expect(say).toHaveTextContent('Point at a service to see its name');

    fireEvent.pointerOver(screen.getByRole('button', { name: 'Figma' }));
    expect(say).toHaveTextContent('Figma');

    fireEvent.focusIn(screen.getByRole('button', { name: 'Vimeo' }));
    expect(say).toHaveTextContent('Vimeo');

    fireEvent.pointerLeave(screen.getByRole('group', { name: `${TOTAL} services` }));
    expect(say).toHaveTextContent('Point at a service to see its name');
  });

  it('opens a pressed service with the link you paste and the address the real matcher loads', () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);

    expect(sheet).not.toHaveClass('on');

    fireEvent.click(screen.getByRole('button', { name: 'YouTube' }));

    expect(sheet).toHaveClass('on');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).toHaveAttribute('aria-label', 'YouTube');
    expect(sheet.querySelector('.es-nm')).toHaveTextContent('YouTube');
    expect(sheet.querySelector('.es-k')).toHaveTextContent('Video');
    expect(sheet.querySelector('.es-k svg')).not.toBeNull();
    expect(sheet.querySelector('.es-a')).toHaveTextContent('youtu.be/dQw4w9WgXcQ');
    expect(sheet.querySelector('.es-b')).toHaveTextContent(bare(matchEmbedService('https://youtu.be/dQw4w9WgXcQ')?.embedUrl));
    expect(sheet.querySelector('.es-b')).toHaveTextContent('youtube.com/embed/dQw4w9WgXcQ');
    expect(sheet.querySelector('.es-nav i')).toHaveTextContent(`1 of ${TOTAL}`);
    expect(sheet.querySelector('.es-g .app path')).not.toBeNull();
  });

  it('pours the color of the service and picks the ink that reads on it', () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);

    fireEvent.click(screen.getByRole('button', { name: 'YouTube' }));
    expect(sheet.querySelector<HTMLElement>('.es-bg i')?.style.background).toBe('rgb(255, 0, 0)');
    expect(sheet.style.getPropertyValue('--ink')).toBe('#fff');

    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Snapchat' }));
    expect(sheet.querySelector<HTMLElement>('.es-bg i')?.style.background).toBe('rgb(255, 252, 0)');
    expect(sheet.style.getPropertyValue('--ink')).toBe('#1f1f1d');
  });

  it('steps to the next and the previous service, around the end', async () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);
    const tiles = shownTiles(container);

    fireEvent.click(tiles[0]);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Next service' }));

    await waitFor(() => expect(sheet.querySelector('.es-nm')).toHaveTextContent(tiles[1].dataset.n ?? ''));
    expect(sheet.querySelector('.es-nav i')).toHaveTextContent(`2 of ${TOTAL}`);
    expect(sheet.querySelectorAll('.es-bg i')).toHaveLength(1);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Previous service' }));
    await waitFor(() => expect(sheet.querySelector('.es-nav i')).toHaveTextContent(`1 of ${TOTAL}`));

    fireEvent.keyDown(within(sheet).getByRole('button', { name: 'Close' }), { key: 'ArrowLeft' });
    await waitFor(() => expect(sheet.querySelector('.es-nav i')).toHaveTextContent(`${TOTAL} of ${TOTAL}`));
    expect(sheet.querySelector('.es-nm')).toHaveTextContent(tiles[TOTAL - 1].dataset.n ?? '');

    fireEvent.keyDown(within(sheet).getByRole('button', { name: 'Close' }), { key: 'ArrowRight' });
    await waitFor(() => expect(sheet.querySelector('.es-nm')).toHaveTextContent(tiles[0].dataset.n ?? ''));
  });

  it('steps only through the services of the pressed kind', async () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);

    fireEvent.click(kindButton(/^Tables/));

    const tables = shownTiles(container);

    expect(tables).toHaveLength(countOf('table'));
    fireEvent.click(tables[0]);
    expect(sheet.querySelector('.es-nav i')).toHaveTextContent(`1 of ${tables.length}`);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Next service' }));
    await waitFor(() => expect(sheet.querySelector('.es-nm')).toHaveTextContent(tables[1].dataset.n ?? ''));
    expect(sheet.querySelector('.es-k')).toHaveTextContent('Table');
  });

  it('moves focus into the open sheet and keeps it there', () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);
    const close = within(sheet).getByRole('button', { name: 'Close', hidden: true });
    const previous = within(sheet).getByRole('button', { name: 'Previous service', hidden: true });
    const next = within(sheet).getByRole('button', { name: 'Next service', hidden: true });

    fireEvent.click(screen.getByRole('button', { name: 'Figma' }));

    expect(close).toHaveFocus();
    expect(container.querySelector('.nc-head')).toHaveAttribute('inert');
    expect(container.querySelector('.nc-body')).toHaveAttribute('inert');

    fireEvent.keyDown(close, { key: 'Tab' });
    expect(previous).toHaveFocus();

    fireEvent.keyDown(previous, { key: 'Tab' });
    expect(next).toHaveFocus();

    fireEvent.keyDown(next, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(next).toHaveFocus();
  });

  it('closes on Escape and gives focus back to the pressed service', () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);
    const figma = screen.getByRole('button', { name: 'Figma' });

    fireEvent.click(figma);
    fireEvent.keyDown(within(sheet).getByRole('button', { name: 'Close' }), { key: 'Escape' });

    expect(sheet).not.toHaveClass('on');
    expect(figma).toHaveFocus();
    expect(container.querySelector('.nc-body')).not.toHaveAttribute('inert');
    expect(sheet.querySelectorAll('.es-bg i')).toHaveLength(0);
  });

  it('closes on Escape pressed anywhere on the page, and on the cross', () => {
    const { container } = renderCard();
    const sheet = sheetOf(container);
    const vimeo = screen.getByRole('button', { name: 'Vimeo' });

    fireEvent.click(vimeo);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(sheet).not.toHaveClass('on');
    expect(vimeo).toHaveFocus();

    fireEvent.click(vimeo);
    expect(sheet).toHaveClass('on');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(sheet).not.toHaveClass('on');
    expect(vimeo).toHaveFocus();
  });

  it('leaves Escape and the arrows alone while no service is open', () => {
    renderCard();

    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
  });

  it('stops listening to the page when it is removed', () => {
    const { container, unmount } = renderCard();
    const sheet = sheetOf(container);

    fireEvent.click(screen.getByRole('button', { name: 'Vimeo' }));
    unmount();

    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true);
    expect(sheet).not.toHaveClass('on');
  });

  it('renders the same markup on the server and on the first client render', async () => {
    const tree = (
      <I18nProvider>
        <ServicesCard />
      </I18nProvider>
    );
    const html = renderToString(tree);

    expect(renderToString(tree)).toBe(html);
    expect(html).toContain('--x:');

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');

    host.innerHTML = html;
    document.body.append(host);

    const before = host.querySelectorAll('.ec-t').length;
    const root = await act(async () => hydrateRoot(host, tree, { onRecoverableError: (error) => console.error(error) }));

    expect(errors).not.toHaveBeenCalled();
    expect(host.querySelectorAll('.ec-t')).toHaveLength(before);

    await act(async () => root.unmount());
    host.remove();
  });
});
