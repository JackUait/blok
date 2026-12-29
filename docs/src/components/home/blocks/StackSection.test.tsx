import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StackSection } from './StackSection';
import { I18nProvider } from '../../../contexts/I18nContext';
import { BLOK_VERSION } from '../../../utils/constants';
import { trackEvent } from '@/lib/analytics';

vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackEvent: vi.fn(),
}));

const renderStack = () =>
  render(
    <I18nProvider>
      <StackSection />
    </I18nProvider>,
  );

const codeOf = (container: HTMLElement): string => container.querySelector('.cw-pre')?.textContent ?? '';

const NAMES = ['JavaScript', 'React', 'Vue', 'Svelte', 'Solid', 'Angular', 'CDN'];

describe('StackSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the heading', () => {
    renderStack();

    expect(screen.getByRole('heading', { level: 2, name: 'Drop it into your stack.' })).toBeInTheDocument();
  });

  it('renders seven toggle buttons with React pressed', () => {
    renderStack();

    const buttons = screen.getAllByRole('button', { pressed: false });

    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('React');
    expect(buttons.map((button) => button.textContent)).toEqual(['JavaScript', 'Vue', 'Svelte', 'Solid', 'Angular', 'CDN']);
  });

  it.each(NAMES)('shows a sample of its own for %s', (name) => {
    const { container } = renderStack();
    const first = codeOf(container);
    const button = screen.getByRole('button', { name });

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    expect(codeOf(container) === first).toBe(name === 'React');
  });

  it('gives plain JavaScript the full editor', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: 'JavaScript' }));

    expect(codeOf(container)).toBe(
      "import { Blok, allTools } from '@bloklabs/core/full';\n\nnew Blok({\n  holder: 'editor',\n  tools: allTools,\n});",
    );
  });

  it('pins the CDN sample to the current version', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /CDN/ }));

    expect(codeOf(container)).toContain(`https://unpkg.com/@bloklabs/core@${BLOK_VERSION}/dist/blok.iife.js`);
  });

  it('colors strings, keywords, tags and decorators', () => {
    const { container } = renderStack();
    const texts = (cls: string) => [...container.querySelectorAll(`.cw-pre .${cls}`)].map((el) => el.textContent);

    fireEvent.click(screen.getByRole('button', { name: 'JavaScript' }));

    expect(texts('hk-k')).toEqual(['import', 'from', 'new']);
    expect(texts('hk-s')).toEqual(["'@bloklabs/core/full'", "'editor'"]);

    fireEvent.click(screen.getByRole('button', { name: /Angular/ }));

    expect(texts('hk-d')).toEqual(['@Component']);
    expect(texts('hk-s')).toContain('`<blok-editor [tools]="tools" />`');

    fireEvent.click(screen.getByRole('button', { name: /React/ }));

    expect(texts('hk-t')).toEqual(['<BlokContent', '/>']);

    fireEvent.click(screen.getByRole('button', { name: /Svelte/ }));

    expect(texts('hk-t')).toEqual(['<script', '>', '</script', '>', '<BlokEditor', '/>']);
  });

  it('mounts the Svelte sample through the adapter component', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Svelte/ }));

    expect(codeOf(container)).toContain("from '@bloklabs/svelte'");
    expect(codeOf(container)).toContain('<BlokEditor tools={allTools} />');
  });

  it('mounts the Solid sample through the adapter component', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Solid/ }));

    expect(codeOf(container)).toContain("from '@bloklabs/solid'");
    expect(codeOf(container)).toContain('<BlokEditor tools={allTools} />');
  });

  it('copies the code that is on screen', async () => {
    const writeText = vi.fn(() => Promise.resolve());

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /React/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy the code' }));

    expect(writeText).toHaveBeenCalledWith(codeOf(container));
    await screen.findByRole('button', { name: 'Copied' });
  });

  it('gives each framework its file name and its install command', () => {
    renderStack();

    expect(screen.getByText('Editor.jsx')).toBeInTheDocument();
    expect(screen.getByText('npm install @bloklabs/react @bloklabs/core')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vue' }));

    expect(screen.getByText('Editor.vue')).toBeInTheDocument();
    expect(screen.getByText('npm install @bloklabs/vue @bloklabs/core')).toBeInTheDocument();
  });

  it('asks for no install with the CDN', () => {
    renderStack();

    fireEvent.click(screen.getByRole('button', { name: 'CDN' }));

    expect(screen.getByText('Nothing to install')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy the install command' })).not.toBeInTheDocument();
  });

  it('has an editor beside the code that can be typed in', () => {
    renderStack();

    expect(screen.getByRole('group', { name: 'A Blok editor you can type in' }).querySelector('[data-demo="try"]')).not.toHaveAttribute('inert');
  });

  it('records which framework was picked', () => {
    renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Vue/ }));

    expect(trackEvent).toHaveBeenCalledWith('framework_card_expand', { framework: 'vue' });
  });
});
