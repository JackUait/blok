import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { BlocksCard } from './BlocksCard';
import { I18nProvider } from '../../../../contexts/I18nContext';

interface MockConfig {
  holder: HTMLElement;
  theme: string;
  minHeight: number;
  tools: Record<string, unknown>;
  data: { blocks: { type: string }[] };
}

const editor = vi.hoisted(() => ({
  coreLoaded: vi.fn(),
  toolsLoaded: vi.fn(),
  created: vi.fn(),
  fail: false,
}));

vi.mock('/dist/blok.mjs', () => {
  editor.coreLoaded();

  class MockBlok {
    isReady: Promise<void>;
    destroyed = false;

    constructor(config: MockConfig) {
      editor.created(config, this);
      config.holder.append(Object.assign(document.createElement('div'), { textContent: `real ${config.data.blocks[0].type}` }));
      this.isReady = editor.fail ? Promise.reject(new Error('no editor')) : Promise.resolve();
    }

    destroy(): void {
      this.destroyed = true;
    }
  }

  return { Blok: MockBlok };
});

vi.mock('/dist/tools.mjs', () => {
  editor.toolsLoaded();

  const names = [
    'Paragraph', 'Header', 'List', 'Table', 'Toggle', 'Callout', 'Database', 'DatabaseRow', 'DatabaseComment', 'Divider', 'Spacer',
    'TableOfContents', 'Quote', 'Code', 'Image', 'ColumnList', 'Column', 'TabsTool', 'TabTool', 'Embed', 'Bookmark', 'Page', 'PageLink',
    'File', 'Audio', 'Video',
  ];

  return Object.fromEntries(names.map((name) => [name, class {}]));
});

const COUNT = 22;

const renderCard = () =>
  render(
    <I18nProvider>
      <BlocksCard />
    </I18nProvider>,
  );

const chip = (name: string): HTMLElement => screen.getByRole('button', { name });
const sheet = (): HTMLElement => screen.getByRole('group', { name: 'Block preview', hidden: true });
const configs = (): MockConfig[] => editor.created.mock.calls.map(([config]) => config as MockConfig);

describe('BlocksCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editor.fail = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
  });

  it('is the slider card the frame expects', () => {
    const { container } = renderCard();
    const root = container.firstElementChild;

    expect(root).toHaveClass('tile', 'nc', 'slide', 'bx', 'bx-whole');
    expect(root).toHaveAttribute('data-toy', 'pink');
  });

  it('shows how many blocks there are, and a chip for each', () => {
    const { container } = renderCard();

    expect(container.querySelector('.nc-head b')).toHaveTextContent(String(COUNT));
    expect(screen.getByRole('heading', { level: 3, name: 'blocks, built in' })).toBeInTheDocument();
    expect(container.querySelectorAll('.nc-body .chips button')).toHaveLength(COUNT);
    expect(chip('Paragraph')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Table of contents').querySelector('svg')).not.toBeNull();
  });

  it('renders the same markup on the server', () => {
    const html = renderToString(
      <I18nProvider>
        <BlocksCard />
      </I18nProvider>,
    );
    const { container } = renderCard();

    const server = document.createElement('div');

    // Parsed first, so only the markup is compared and not how it is spelled.
    server.innerHTML = html;
    const walker = document.createTreeWalker(server, NodeFilter.SHOW_COMMENT);
    const comments: Comment[] = [];

    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      comments.push(node as Comment);
    }
    for (const comment of comments) {
      comment.remove();
    }

    expect(server.innerHTML).toBe(container.innerHTML);
    expect(html).toContain(`<b>${COUNT}</b>`);
  });

  // A mocked bundle's factory runs once per file, on the first fetch. These two
  // tests read that, so they must stay ahead of every test that opens a block.
  it('loads nothing of the editor before the card is used', async () => {
    renderCard();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(editor.coreLoaded).not.toHaveBeenCalled();
    expect(editor.toolsLoaded).not.toHaveBeenCalled();
    expect(editor.created).not.toHaveBeenCalled();
    expect(document.querySelector('.bx-lot')).toBeNull();
  });

  it('starts fetching the editor when the pointer enters the card', async () => {
    const { container } = renderCard();
    const root = container.firstElementChild;

    if (root === null) throw new Error('no card');
    // React Testing Library's pointerEnter sends pointerover; the card listens for the real event.
    root.dispatchEvent(new Event('pointerenter'));

    await waitFor(() => expect(editor.coreLoaded).toHaveBeenCalledTimes(1));
    expect(editor.toolsLoaded).toHaveBeenCalledTimes(1);
    expect(editor.created).not.toHaveBeenCalled();
  });

  it('opens the pressed block as a real block', async () => {
    const { container } = renderCard();

    fireEvent.click(chip('Table'));

    expect(sheet()).toHaveClass('on');
    expect(chip('Table')).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('.bx-top b')).toHaveTextContent('Table');
    expect(container.querySelector('.bx-top .bx-ico svg')).not.toBeNull();
    expect(within(sheet()).getByText(/^Rows and columns where every cell/)).toBeInTheDocument();
    expect(within(sheet()).getByText(`4 of ${COUNT}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    // Blok waits in the block's place.
    expect(within(sheet()).getByRole('status')).toHaveTextContent('Blok is fetching the real Table block');
    expect(container.querySelector('.bx-loader .bk svg')).not.toBeNull();

    await waitFor(() => expect(container.querySelector('.bx-stage .bx-hold.rdy')).toHaveTextContent('real table'));

    const [config] = configs();

    expect(config.theme).toBe('light');
    expect(config.minHeight).toBe(0);
    // The chips' own tools, and the parts Database, Columns and Tabs are made of.
    expect(Object.keys(config.tools).sort()).toEqual(
      [
        'audio', 'bookmark', 'callout', 'code', 'column', 'column_list', 'database', 'database-comment', 'database-row', 'divider', 'embed', 'file',
        'header', 'image', 'list', 'page', 'page-link', 'paragraph', 'quote', 'spacer', 'tab', 'table', 'table_of_contents', 'tabs', 'toggle', 'video',
      ],
    );
    await waitFor(() => expect(within(sheet()).queryByRole('status')).toBeNull());
  });

  it('opens Page and Page link as real blocks that know their pages', async () => {
    const { container } = renderCard();

    fireEvent.click(chip('Page'));
    expect(within(sheet()).getByText('18 of 22')).toBeInTheDocument();
    expect(within(sheet()).getByText(/^A page inside the page\./)).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('.bx-stage .bx-hold.rdy')).toHaveTextContent('real page'));

    fireEvent.click(screen.getByRole('button', { name: 'Next block' }));
    expect(within(sheet()).getByText('19 of 22')).toBeInTheDocument();
    expect(within(sheet()).getByText(/^A link to a page that already exists\./)).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('.bx-stage .bx-hold.rdy')).toHaveTextContent('real page-link'));

    const { tools, data } = configs()[0] as MockConfig & { data: { blocks: { type: string; data: { pageId: string } }[] } };

    for (const key of ['page', 'page-link']) {
      const tool = tools[key] as { config: { resolve: (id: string) => unknown; href?: unknown; open?: unknown } };

      expect(tool.config.resolve(data.blocks[0].data.pageId), key).toEqual({ title: 'Launch plan', icon: { type: 'emoji', value: '🚀' } });
      // The site has no such pages: with no href and no open, a press goes nowhere.
      expect(tool.config.href, key).toBeUndefined();
      expect(tool.config.open, key).toBeUndefined();
    }
  });

  it('builds the block for the dark theme when the site is dark', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    renderCard();
    fireEvent.click(chip('Quote'));

    await waitFor(() => expect(configs()[0]?.theme).toBe('dark'));
  });

  it('steps to the next and the previous block, around the ends', async () => {
    const { container } = renderCard();

    fireEvent.click(chip('Paragraph'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous block' }));

    expect(within(sheet()).getByText(`${COUNT} of ${COUNT}`)).toBeInTheDocument();
    expect(within(sheet()).getByText('Video')).toBeInTheDocument();
    expect(chip('Video')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Paragraph')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Next block' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next block' }));

    expect(within(sheet()).getByText(`2 of ${COUNT}`)).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('.bx-stage .bx-hold.rdy')).toHaveTextContent('real header'));
    expect(container.querySelectorAll('.bx-stage .bx-hold')).toHaveLength(1);
  });

  it('steps with the arrow keys', () => {
    renderCard();
    fireEvent.click(chip('List'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowRight' });

    expect(within(sheet()).getByText(`4 of ${COUNT}`)).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowLeft' });

    expect(within(sheet()).getByText(`3 of ${COUNT}`)).toBeInTheDocument();
  });

  it('keeps its keys and presses from the slider around it', () => {
    const onKeyDown = vi.fn();
    const onPointerDown = vi.fn();

    render(
      <div onKeyDown={onKeyDown} onPointerDown={onPointerDown}>
        <I18nProvider>
          <BlocksCard />
        </I18nProvider>
      </div>,
    );
    fireEvent.click(chip('List'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowRight' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Close' }));

    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onPointerDown).not.toHaveBeenCalled();
  });

  it('closes on Escape and gives focus back to the chip', () => {
    renderCard();
    fireEvent.click(chip('Callout'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });

    expect(sheet()).not.toHaveClass('on');
    expect(chip('Callout')).toHaveFocus();
    expect(chip('Callout')).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves Escape to the block when the block used it', () => {
    renderCard();
    fireEvent.click(chip('Callout'));

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    event.preventDefault();
    screen.getByRole('button', { name: 'Close' }).dispatchEvent(event);

    expect(sheet()).toHaveClass('on');
  });

  it('closes with the close button, back to the chip of the block it showed', () => {
    renderCard();
    fireEvent.click(chip('Paragraph'));
    fireEvent.click(screen.getByRole('button', { name: 'Next block' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(sheet()).not.toHaveClass('on');
    expect(chip('Header')).toHaveFocus();
  });

  it('says so when the block cannot be loaded', async () => {
    editor.fail = true;
    renderCard();
    fireEvent.click(chip('Code'));

    await waitFor(() => expect(within(sheet()).getByRole('status')).toHaveTextContent('This block could not be loaded here.'));
  });

  it('destroys its editors and leaves nothing behind when it goes', async () => {
    const { container, unmount } = renderCard();

    fireEvent.click(chip('Divider'));
    await waitFor(() => expect(container.querySelector('.bx-stage .bx-hold.rdy')).not.toBeNull());
    expect(document.querySelector('.bx-lot')).not.toBeNull();

    const built = editor.created.mock.calls.map(([, instance]) => instance as { destroyed: boolean });

    expect(built.length).toBeGreaterThan(0);
    unmount();

    await waitFor(() => expect(built.every((instance) => instance.destroyed)).toBe(true));
    expect(document.querySelector('.bx-lot')).toBeNull();
  });
});
