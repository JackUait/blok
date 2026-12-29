import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import RoadmapPage from './RoadmapPage';
import { I18nProvider } from '../contexts/I18nContext';
import { AREAS, COMING, COMPARISONS } from '../roadmap/roadmap-data';
import { getRouteMetadata } from '../seo/route-metadata';
import { PRERENDER_PATHS } from '../prerender-paths';
import { NAV_LINKS } from '../utils/constants';

const renderRoadmap = () =>
  render(
    <MemoryRouter>
      <I18nProvider>
        <RoadmapPage />
      </I18nProvider>
    </MemoryRouter>,
  );

const ALL = AREAS.flatMap((area) => area.features);

describe('RoadmapPage', () => {
  it('is linked, prerendered, and titled as its metadata says', () => {
    renderRoadmap();

    expect(NAV_LINKS.map((link) => link.href)).toContain('/roadmap');
    expect(PRERENDER_PATHS).toContain('/roadmap');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(getRouteMetadata('/roadmap')?.h1 ?? 'no h1');
  });

  it('starts with what is coming, each with its stage', () => {
    renderRoadmap();

    const coming = within(screen.getByTestId('coming-section')).getAllByRole('listitem');
    expect(coming.map((item) => item.querySelector('h2')?.textContent)).toEqual(COMING.map((item) => item.title));
    expect(coming.map((item) => item.querySelector('.pill')?.textContent)).toEqual(['In progress', 'In progress', 'Planned', 'Planned']);
  });

  it('backs every claim about Notion with a page of Notion\'s own', () => {
    renderRoadmap();

    const links = screen.getAllByRole('link', { name: /^Source: / });
    expect(links).toHaveLength(COMPARISONS.length);
    links.forEach((link) => {
      const { protocol, hostname } = new URL(link.getAttribute('href') ?? '');
      expect(protocol).toBe('https:');
      expect(['www.notion.com', 'developers.notion.com']).toContain(hostname);
    });
  });

  it('lists every feature, and only the new ones under "New"', () => {
    renderRoadmap();
    const titles = () => screen.queryAllByRole('heading', { level: 4 }).map((heading) => heading.textContent);

    expect(titles()).toEqual(ALL.map((feature) => feature.title));

    fireEvent.click(screen.getByRole('button', { name: 'New' }));

    expect(titles()).toEqual(ALL.filter((feature) => feature.status === 'new').map((feature) => feature.title));
    expect(screen.getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('counts its features and puts the new ones in a row', () => {
    renderRoadmap();

    expect(screen.getByRole('heading', { level: 2, name: `All ${ALL.length} features.` })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'New features' })).getAllByRole('heading').map((heading) => heading.textContent)).toEqual(
      ALL.filter((feature) => feature.status === 'new').map((feature) => feature.title),
    );
  });

  it('names each feature once', () => {
    const titles = ALL.map((feature) => feature.title);

    expect(new Set(titles).size).toBe(titles.length);
  });
});
