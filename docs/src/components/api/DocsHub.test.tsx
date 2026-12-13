import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../contexts/I18nContext';
import { DocsHub } from './DocsHub';
import { MODULE_ORDER } from './api-nav';
import { TOOL_SECTIONS } from '../tools/tools-data';
import { DOCS_HUB_SUMMARIES } from './docs-hub-summaries';
import { useApiTranslations } from '../../hooks/useApiTranslations';
import { useToolsTranslations } from '../../hooks/useToolsTranslations';

const renderHub = () =>
  render(
    <MemoryRouter initialEntries={['/docs']}>
      <I18nProvider>
        <DocsHub />
      </I18nProvider>
    </MemoryRouter>,
  );

describe('DocsHub', () => {
  it('renders a single H1 naming the documentation', () => {
    renderHub();
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(/blok documentation/i);
  });

  it('links to every API module as a real anchor', () => {
    const { container } = renderHub();

    const hrefs = new Set(
      Array.from(container.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')),
    );

    for (const id of MODULE_ORDER) {
      expect(hrefs).toContain(`/docs/${id}/`);
    }
  });

  it('links to every built-in tool as a real anchor', () => {
    const { container } = renderHub();

    const hrefs = new Set(
      Array.from(container.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')),
    );

    for (const tool of TOOL_SECTIONS) {
      expect(hrefs).toContain(`/docs/${tool.id}/`);
    }
  });

  it('groups the links under H2 section headings', () => {
    renderHub();
    const groups = screen.getAllByRole('heading', { level: 2 });
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(
      groups.some((heading) => /getting started/i.test(heading.textContent ?? '')),
    ).toBe(true);
  });

  it('gives each link a short description so the page is not a bare list', () => {
    renderHub();
    const quickStart = screen.getByTestId('docs-hub-entry-quick-start');
    expect(within(quickStart).getByRole('link')).toHaveAttribute('href', '/docs/quick-start/');
    expect(quickStart).toHaveTextContent(/get up and running/i);
  });

  describe('card text', () => {
    const prerender = (): Document => {
      const html = renderToString(
        <MemoryRouter initialEntries={['/docs']}>
          <I18nProvider>
            <DocsHub />
          </I18nProvider>
        </MemoryRouter>,
      );
      return new DOMParser().parseFromString(html, 'text/html');
    };

    // Typo inserts NBSPs after short words.
    const plain = (text: string | null | undefined): string =>
      (text ?? '').replace(/\u00A0/g, ' ').trim();

    /** The full descriptions the destination pages render, by card id. */
    const fullDescriptions = (): Map<string, string> => {
      const out = new Map<string, string>();
      const Probe = () => {
        const { apiSections } = useApiTranslations();
        const { toolSections } = useToolsTranslations();
        for (const section of apiSections) {
          if (section.description) out.set(section.id, section.description);
        }
        for (const tool of toolSections) {
          if (!out.has(tool.id)) out.set(tool.id, tool.description);
        }
        return null;
      };
      renderToString(
        <MemoryRouter>
          <I18nProvider>
            <Probe />
          </I18nProvider>
        </MemoryRouter>,
      );
      return out;
    };

    it('every card shows its authored summary, not the full description', () => {
      const doc = prerender();
      const cards = Array.from(doc.querySelectorAll('li[data-blok-testid^="docs-hub-entry-"]'));
      const full = fullDescriptions();
      const summaries = DOCS_HUB_SUMMARIES.en;

      expect(cards.length).toBeGreaterThan(60);

      for (const card of cards) {
        const id = card.getAttribute('data-blok-testid')?.replace('docs-hub-entry-', '') ?? '';
        const link = card.querySelector('a');
        const label = link?.firstElementChild;
        const description = full.get(id) ?? '';

        expect(summaries[id], `summary for "${id}"`).toBeDefined();
        expect(plain(label?.nextElementSibling?.textContent), `card "${id}"`).toBe(summaries[id]);
        // The presets and server cards have no API or tool description to leak.
        if (description !== '' && description.trim() !== summaries[id]) {
          expect(plain(card.textContent)).not.toContain(plain(description));
        }
      }
    });

    it('has no summary for a card the hub does not render', () => {
      const doc = prerender();
      const rendered = Array.from(doc.querySelectorAll('li[data-blok-testid^="docs-hub-entry-"]'))
        .map((card) => card.getAttribute('data-blok-testid')?.replace('docs-hub-entry-', ''))
        .sort();

      expect(Object.keys(DOCS_HUB_SUMMARIES.en).sort()).toEqual(rendered);
    });

    it('keeps every summary to one short plain sentence', () => {
      for (const [id, summary] of Object.entries(DOCS_HUB_SUMMARIES.en)) {
        const where = `summary for "${id}"`;
        expect(summary.length, where).toBeLessThanOrEqual(140);
        expect(summary, where).toMatch(/\.$/);
        expect(summary, where).not.toMatch(/[.!?]\s+[A-Z]/);
        expect(summary, where).not.toMatch(/[`\n—–<>]/);
      }
    });
  });

  it('is built from the lab blocks: a yellow top block, labels with a colored square, a block per page', () => {
    renderHub();
    const hub = screen.getByTestId('docs-hub');
    expect(hub).toHaveClass('hub-main');
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toHaveAttribute('data-toy', 'yellow');
    const labels = screen.getAllByRole('heading', { level: 2 });
    expect(labels.slice(0, 3).map((label) => label.getAttribute('data-dot'))).toEqual(['yellow', 'blue', 'green']);
    expect(within(screen.getByTestId('docs-hub-entry-quick-start')).getByRole('link')).toHaveClass('tile', 'hub-card');
  });
});
