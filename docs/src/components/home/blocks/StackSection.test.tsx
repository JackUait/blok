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

const FILES = [
  ['Vanilla JS / TypeScript', 'editor.ts'],
  ['React', 'Editor.tsx'],
  ['Vue', 'Editor.vue'],
  ['Svelte', 'Editor.svelte'],
  ['Solid', 'Editor.tsx'],
  ['Angular', 'editor.component.ts'],
  ['CDN', 'index.html'],
] as const;

describe('StackSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the heading with no paragraph under it', () => {
    const { container } = renderStack();

    expect(screen.getByRole('heading', { level: 2, name: 'Drop Blok into your stack' })).toBeInTheDocument();
    expect(container.querySelector('.b-sec p')).toBeNull();
  });

  it('renders seven toggle buttons with the first one pressed', () => {
    renderStack();

    const buttons = screen.getAllByRole('button', { pressed: false });

    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('Vanilla JS / TypeScript');
    expect(buttons.map((button) => button.querySelector('b')?.textContent)).toEqual(['React', 'Vue', 'Svelte', 'Solid', 'Angular', 'CDN']);
  });

  it('gives each block its name, its one-line description and its mark', () => {
    renderStack();

    const cdn = screen.getByRole('button', { name: /CDN/ });

    expect(cdn).toHaveTextContent('Use Blok without a bundler');
    expect(cdn.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    expect(screen.getByRole('button', { name: /React/ })).toHaveTextContent('A hook and a component');
  });

  it('carries each brand color, with white ink only on Angular', () => {
    renderStack();

    const colorOf = (name: RegExp) => screen.getByRole('button', { name }).style.getPropertyValue('--c');

    expect(colorOf(/Vanilla/)).toBe('#F7DF1E');
    expect(colorOf(/React/)).toBe('#61DAFB');
    expect(colorOf(/Vue/)).toBe('#4FC08D');
    expect(colorOf(/Svelte/)).toBe('#FF3E00');
    expect(colorOf(/Solid/)).toBe('#2C4F7C');
    expect(colorOf(/Angular/)).toBe('#DD0031');
    expect(colorOf(/CDN/)).toBe('#E34F26');
    expect(screen.getByRole('button', { name: /Angular/ }).style.getPropertyValue('--ci')).toBe('#fff');
    expect(screen.getByRole('button', { name: /React/ }).style.getPropertyValue('--ci')).toBe('#1c1c1b');
    expect(screen.getByRole('button', { name: /Solid/ }).style.getPropertyValue('--ci')).toBe('#fff');
    expect(screen.getByRole('button', { name: /Svelte/ }).style.getPropertyValue('--ci')).toBe('#1c1c1b');
  });

  it.each(FILES)('shows the %s sample in %s when its block is pressed', (name, file) => {
    const { container } = renderStack();
    const button = screen.getByRole('button', { name: new RegExp(name.replace('/', '\\/')) });

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    expect(container.querySelector('.cw-file')).toHaveTextContent(file);
  });

  it('paints the file square in the selected brand color', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Vue/ }));

    const win = container.querySelector<HTMLElement>('.t-fwcode');

    expect(win?.style.getPropertyValue('--c')).toBe('#4FC08D');
  });

  it('shows the vanilla sample first', () => {
    const { container } = renderStack();

    expect(codeOf(container)).toBe(
      "import { Blok, defaultTools } from '@bloklabs/core/full';\n\nnew Blok({\n  holder: 'editor',\n  tools: defaultTools,\n});",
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
    expect(codeOf(container)).toContain('<BlokEditor tools={defaultTools} />');
  });

  it('mounts the Solid sample through the adapter component', () => {
    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Solid/ }));

    expect(codeOf(container)).toContain("from '@bloklabs/solid'");
    expect(codeOf(container)).toContain('<BlokEditor tools={defaultTools} />');
  });

  it('copies the code that is on screen', async () => {
    const writeText = vi.fn(() => Promise.resolve());

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    const { container } = renderStack();

    fireEvent.click(screen.getByRole('button', { name: /React/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(codeOf(container));
    await screen.findByRole('button', { name: 'Copied' });
  });

  it('records which framework was picked', () => {
    renderStack();

    fireEvent.click(screen.getByRole('button', { name: /Vue/ }));

    expect(trackEvent).toHaveBeenCalledWith('framework_card_expand', { framework: 'vue' });
  });
});
