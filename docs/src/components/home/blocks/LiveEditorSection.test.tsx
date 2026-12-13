import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../../contexts/I18nContext';
import { LiveEditorSection } from './LiveEditorSection';

interface MockConfig {
  holder: HTMLElement;
  tools: unknown;
  minHeight: number;
  theme: string;
  data: { blocks: { id: string; type: string; data: Record<string, unknown> }[] };
  onChange: () => void;
}

const editor = vi.hoisted(() => ({
  loaded: vi.fn(),
  created: vi.fn(),
  destroy: vi.fn(),
  setTheme: vi.fn(),
  save: vi.fn(),
  ready: Promise.resolve(),
}));

vi.mock('/dist/blok.mjs', () => {
  editor.loaded();

  class MockBlok {
    isReady = editor.ready;
    save = editor.save;
    destroy = editor.destroy;
    theme = { set: editor.setTheme };

    constructor(config: MockConfig) {
      editor.created(config);
    }
  }

  return { Blok: MockBlok };
});

vi.mock('/dist/tools.mjs', () => {
  const names = ['Paragraph', 'Header', 'List', 'Quote', 'Callout', 'Code', 'Toggle', 'Bold', 'Italic', 'Underline', 'Strikethrough', 'InlineCode', 'Equation', 'SupSub', 'Link', 'Marker', 'ClearFormat', 'Table'];

  // defaultInlineTools holds empty settings, not classes: a tool built from it does not start.
  return { ...Object.fromEntries(names.map((name) => [name, class {}])), defaultInlineTools: { marker: {} } };
});

type Notice = Pick<IntersectionObserverEntry, 'isIntersecting'>;

const observers: { notify: (batch: Notice[]) => void; options?: IntersectionObserverInit; disconnect: ReturnType<typeof vi.fn> }[] = [];

class ControlledObserver {
  disconnect = vi.fn();

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    observers.push({
      notify: (batch) => callback(batch as IntersectionObserverEntry[], this as unknown as IntersectionObserver),
      options,
      disconnect: this.disconnect,
    });
  }

  observe(): void {}

  unobserve(): void {}
}

const SAVED = {
  time: 1,
  blocks: [
    { id: 'h', type: 'header', data: { text: 'Spring launch', level: 1 } },
    { id: 'p', type: 'paragraph', data: { text: 'The plan' } },
    { id: 'l1', type: 'list', data: { style: 'checklist', text: 'Book the launch call', checked: true } },
  ],
  version: '3.0.0',
};

const section = <I18nProvider><MemoryRouter><LiveEditorSection /></MemoryRouter></I18nProvider>;

const comeNear = async (): Promise<void> => {
  await act(async () => {
    observers[observers.length - 1].notify([{ isIntersecting: true }]);
    await Promise.resolve();
  });
};

const configOf = (): MockConfig => editor.created.mock.calls[0][0] as MockConfig;

describe('LiveEditorSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    observers.length = 0;
    editor.save.mockResolvedValue(SAVED);
    vi.stubGlobal('IntersectionObserver', ControlledObserver);
    window.localStorage.setItem('blok-docs-theme', 'light');
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders the heading with "Type." marked', () => {
    const { container } = render(section);
    const heading = screen.getByRole('heading', { level: 2, name: 'Don’t read about it. Type.' });

    expect(heading.parentElement).toHaveClass('b-sec', 'live-head');
    expect(heading.querySelector('u.ub')).toHaveTextContent('Type.');
    expect(container.querySelector('.live-head p')).toBeNull();
  });

  it('sends the reader on to the full editor with every block, right under the tile', () => {
    const { container } = render(section);
    const link = screen.getByRole('link', { name: 'Try every block in the full editor' });

    expect(link).toHaveAttribute('href', '/demo/');
    expect(container.querySelector('.tile.live')?.nextElementSibling).toContainElement(link);
  });

  it('renders the tile in two parts: the sheet and the JSON panel', () => {
    const { container } = render(section);
    const tile = container.querySelector('.tile.live');

    expect(tile).not.toHaveClass('shut');
    expect(tile?.querySelector('.live-l > .live-sheet')).not.toBeNull();
    expect(tile?.querySelector('.live-r > .live-clip > pre')).not.toBeNull();
  });

  it('renders the same markup on the server and on the first client render', () => {
    const markup = renderToStaticMarkup(section);

    expect(render(section).container.innerHTML).toBe(markup);
  });

  it('shows the loading line until the editor is ready', async () => {
    render(section);

    expect(screen.getByText('Loading the editor…')).toHaveClass('live-wait');

    await comeNear();

    await waitFor(() => expect(screen.queryByText('Loading the editor…')).not.toBeInTheDocument());
  });

  it('loads nothing until the tile is near the viewport', async () => {
    render(section);

    await act(async () => {
      observers[observers.length - 1].notify([{ isIntersecting: false }]);
      await Promise.resolve();
    });

    expect(editor.created).not.toHaveBeenCalled();
    expect(observers[observers.length - 1].options?.rootMargin).toBe('600px');

    await comeNear();

    await waitFor(() => expect(editor.created).toHaveBeenCalledOnce());
  });

  it('mounts the editor in the sheet with every tool, the site theme and the sample document', async () => {
    const { container } = render(section);

    await comeNear();
    await waitFor(() => expect(editor.created).toHaveBeenCalledOnce());

    const config = configOf();

    expect(config.holder.parentElement).toBe(container.querySelector('.live-sheet'));
    const tools = config.tools as Record<string, { class?: unknown; inlineToolbar?: boolean; config?: unknown }>;

    expect(Object.keys(tools).sort()).toEqual(['bold', 'callout', 'clearFormat', 'code', 'equation', 'header', 'inlineCode', 'italic', 'link', 'list', 'marker', 'paragraph', 'quote', 'strikethrough', 'supSub', 'toggle', 'underline']);
    Object.values(tools).forEach((tool) => expect(typeof tool.class).toBe('function'));
    expect(tools.code.inlineToolbar).toBe(false);
    expect(tools.header.inlineToolbar).toBe(true);
    expect(tools.paragraph.config).toEqual({ preserveBlank: true });
    expect(config.minHeight).toBe(0);
    expect(config.theme).toBe('light');
    expect(config.data.blocks).toEqual([
      { id: 'h', type: 'header', data: { text: 'Spring launch', level: 1 } },
      { id: 'p', type: 'paragraph', data: { text: 'The plan for <b>Atlas 2.0</b>. Change this line and watch the right side.' } },
      { id: 'l1', type: 'list', data: { style: 'checklist', text: 'Book the launch call', checked: true } },
      { id: 'l2', type: 'list', data: { style: 'checklist', text: 'Record the demo video', checked: false } },
    ]);
  });

  it('starts the editor in the dark theme when the site is dark', async () => {
    window.localStorage.setItem('blok-docs-theme', 'dark');
    render(section);

    await comeNear();
    await waitFor(() => expect(editor.created).toHaveBeenCalledOnce());

    expect(configOf().theme).toBe('dark');
  });

  it('hands a site theme change to the running editor', async () => {
    render(section);
    await comeNear();
    await waitFor(() => expect(editor.created).toHaveBeenCalledOnce());

    act(() => {
      window.dispatchEvent(new CustomEvent('blok-docs:theme-change', { detail: 'dark' }));
    });

    await waitFor(() => expect(editor.setTheme).toHaveBeenLastCalledWith('dark'));
  });

  it('renders what save() returned: the top fields, then one colored block per saved block', async () => {
    const { container } = render(section);

    await comeNear();
    await waitFor(() => expect(container.querySelectorAll('.jb')).toHaveLength(3));

    const pre = container.querySelector('.live-r pre');
    const cards = [...container.querySelectorAll<HTMLElement>('.jb')];

    expect(pre?.firstElementChild).toHaveClass('jx');
    expect(pre?.firstElementChild?.textContent).toBe('{  "time": 1,  "version": "3.0.0",  "blocks": [');
    expect(cards.map((c) => [c.dataset.id, c.dataset.c, c.querySelector('.jb-h b')?.textContent])).toEqual([
      ['h', 'pink', 'header'],
      ['p', 'paper', 'paragraph'],
      ['l1', 'green', 'list'],
    ]);
    expect(cards[0].querySelector('code')?.textContent).toBe('{  "id": "h",  "type": "header",  "data": {    "text": "Spring launch",    "level": 1  }},');
    expect(cards[2].querySelector('code')?.textContent?.endsWith('}')).toBe(true);
    expect(cards[2].nextElementSibling).toHaveClass('jx');
    expect(cards[2].nextElementSibling?.textContent).toBe('  ]}');
    expect(pre?.lastElementChild).toHaveClass('jrail');
    expect(container.querySelector('.jn')).toBeNull();
    expect(container.querySelector('.jb.on, .jb.new')).toBeNull();
  });

  it('redraws the changed block when the editor reports a change, and marks what changed', async () => {
    const { container } = render(section);

    await comeNear();
    await waitFor(() => expect(container.querySelectorAll('.jb')).toHaveLength(3));

    editor.save.mockResolvedValue({
      ...SAVED,
      blocks: [SAVED.blocks[0], { id: 'p', type: 'paragraph', data: { text: 'The plans' } }, SAVED.blocks[2]],
    });
    await act(async () => {
      configOf().onChange();
      await Promise.resolve();
    });

    await waitFor(() => expect(container.querySelector('.jn')).toHaveTextContent('s'));
    expect(container.querySelector('.jn')?.closest('.jb')).toHaveAttribute('data-id', 'p');
    expect(container.querySelector('.jb.on')).toHaveAttribute('data-id', 'p');
  });

  it('saves again after typing in the editor', async () => {
    const { container } = render(section);

    await comeNear();
    await waitFor(() => expect(container.querySelectorAll('.jb')).toHaveLength(3));
    editor.save.mockClear();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);

      return 1;
    });

    await act(async () => {
      fireEvent.input(configOf().holder);
      await Promise.resolve();
    });

    expect(editor.save).toHaveBeenCalledOnce();
  });

  it('adds a block that appears later as a new card', async () => {
    const { container } = render(section);

    await comeNear();
    await waitFor(() => expect(container.querySelectorAll('.jb')).toHaveLength(3));

    editor.save.mockResolvedValue({ ...SAVED, blocks: [...SAVED.blocks, { id: 'q', type: 'quote', data: { text: '' } }] });
    await act(async () => {
      configOf().onChange();
      await Promise.resolve();
    });

    await waitFor(() => expect(container.querySelector('.jb.new')).toHaveAttribute('data-id', 'q'));
    expect(container.querySelector('.jb.new')).toHaveAttribute('data-c', 'orange');
  });

  it('folds and unfolds the JSON panel from the button', () => {
    const { container } = render(section);
    const tile = container.querySelector('.tile.live');
    const fold = screen.getByRole('button', { name: 'Hide the JSON' });

    expect(fold).toHaveClass('live-fold');
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(fold.getAttribute('aria-controls')).toBe(container.querySelector('.live-r pre')?.id);

    fireEvent.click(fold);

    expect(tile).toHaveClass('shut');
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(fold).toHaveAccessibleName('Show the JSON');

    fireEvent.click(fold);

    expect(tile).not.toHaveClass('shut');
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(fold).toHaveAccessibleName('Hide the JSON');
  });

  it('opens the folded panel on a click anywhere on its strip', () => {
    const { container } = render(section);
    const tile = container.querySelector('.tile.live');
    const strip = container.querySelector('.live-r');

    if (strip === null) throw new Error('no panel');

    fireEvent.click(strip);
    expect(tile).not.toHaveClass('shut');

    fireEvent.click(screen.getByRole('button', { name: 'Hide the JSON' }));
    fireEvent.click(strip);

    expect(tile).not.toHaveClass('shut');
    expect(screen.getByRole('button', { name: 'Hide the JSON' })).toBeInTheDocument();
  });

  it('says so when the editor cannot be loaded', async () => {
    editor.created.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    render(section);

    await comeNear();

    await waitFor(() => expect(screen.getByText('The editor could not be loaded here.')).toHaveClass('live-wait'));
  });

  it('destroys the editor and stops watching on unmount', async () => {
    const { unmount } = render(section);

    await comeNear();
    await waitFor(() => expect(editor.created).toHaveBeenCalledOnce());

    unmount();

    expect(editor.destroy).toHaveBeenCalledOnce();
  });

  it('never loads the editor when it is unmounted before it comes near', async () => {
    const { unmount } = render(section);
    const watcher = observers[observers.length - 1];

    unmount();
    await act(async () => {
      watcher.notify([{ isIntersecting: true }]);
      await Promise.resolve();
    });

    expect(watcher.disconnect).toHaveBeenCalled();
    expect(editor.created).not.toHaveBeenCalled();
  });
});
