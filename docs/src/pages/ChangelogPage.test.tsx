import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import ChangelogPage from './ChangelogPage';
import { I18nProvider } from '../contexts/I18nContext';
import enJson from '../i18n/en.json';
import type { Release } from '@/types/changelog';

const en = enJson.changelog;

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void };

// The page reads the changelog through a build-time `?raw` import, so the test
// substitutes the source file rather than stubbing a network response.
const FIXTURE_CHANGELOG = vi.hoisted(
  () => `# Changelog

## [1.0.0](https://github.com/JackUait/blok/compare/v0.9.1...v1.0.0) (2024-01-01)

### ✨ Features

- **Initial release with \`config.uploader\`** — The first stable cut.
  - Blocks are stored as JSON.
  - The toolbar can sit on either side.

## [0.9.1](https://github.com/JackUait/blok/compare/v0.9.0...v0.9.1) (2023-12-01)

### 🐛 Bug Fixes

- Fix a thing

### ⚠ BREAKING CHANGES

- Drop the legacy API
`,
);

vi.mock('../../../CHANGELOG.md?raw', () => ({ default: FIXTURE_CHANGELOG }));

// Lets a single test hand the page a release the parser cannot produce today,
// so the untranslated-label fallback can be exercised.
const parsedReleasesOverride = vi.hoisted(() => ({ current: null as Release[] | null }));

vi.mock('../utils/changelog-parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/changelog-parser')>();

  return {
    ...actual,
    parseChangelog: (markdown: string): Release[] =>
      parsedReleasesOverride.current ?? actual.parseChangelog(markdown),
  };
});

const renderChangelogPage = () =>
  render(
    <MemoryRouter>
      <I18nProvider>
        <ChangelogPage />
      </I18nProvider>
    </MemoryRouter>
  );

describe('ChangelogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as GtagWindow).gtag = vi.fn();
  });

  afterEach(() => {
    delete (window as GtagWindow).gtag;
    parsedReleasesOverride.current = null;
    vi.restoreAllMocks();
  });

  describe('content', () => {
    it('renders release entries without any network request', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      renderChangelogPage();

      // Prerendering runs no effects: a fetched changelog would freeze this
      // route's HTML at its loading state and ship no prose to crawlers.
      expect(screen.getByText('v1.0.0')).toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('renders a code span nested inside a bold title as code', () => {
      renderChangelogPage();

      expect(screen.getByText('config.uploader').tagName).toBe('CODE');
    });

    it('renders each sub-bullet of a change as its own list item', () => {
      renderChangelogPage();

      expect(screen.getByText('Blocks are stored as JSON.').tagName).toBe('LI');
      expect(screen.getByText('The toolbar can sit on either side.').tagName).toBe('LI');
    });

    it('prints the leading change once rather than repeating it as a highlight', () => {
      renderChangelogPage();

      expect(screen.getAllByText('The first stable cut.')).toHaveLength(1);
    });

    it('renders the hero title in English by default', () => {
      renderChangelogPage();

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.title);
    });

    it('has no badge and no subtitle around the title', () => {
      renderChangelogPage();

      expect(screen.queryByText(en.badge)).not.toBeInTheDocument();
      expect(screen.queryByText(en.description)).not.toBeInTheDocument();
    });

    it('groups the changes of a release by kind, breaking first', () => {
      const { container } = renderChangelogPage();

      const older = container.querySelectorAll('.cl-rel')[1];
      const headings = [...older.querySelectorAll('h3.cl-kind')];
      expect(headings.map((heading) => heading.textContent)).toEqual([en.category.breaking, en.category.fix]);
      expect(headings[0]).toHaveAttribute('data-kind', 'breaking');
      expect(headings[0].nextElementSibling).toHaveTextContent('Drop the legacy API');
      expect(headings[1].nextElementSibling).toHaveTextContent('Fix a thing');
    });

    it('draws a release as two plain columns, with no colored block and no icon', () => {
      const { container } = renderChangelogPage();

      expect(container.querySelectorAll('.cl-rel').length).toBeGreaterThan(0);
      expect(container.querySelector('.cl-rel.tile, .cl-kind svg')).toBeNull();
    });

    it('labels a bare-⚠ BREAKING CHANGES entry as breaking', () => {
      renderChangelogPage();

      expect(screen.getByText(en.category.breaking)).toBeInTheDocument();
    });

    it('renders the release date in the date it was tagged, west of UTC', () => {
      // Bare YYYY-MM-DD parses as UTC midnight, so any zone behind UTC used to
      // render the previous day.
      const originalTz = process.env.TZ;
      process.env.TZ = 'America/Los_Angeles';

      try {
        renderChangelogPage();

        expect(screen.getByText('Jan 1, 2024')).toBeInTheDocument();
      } finally {
        process.env.TZ = originalTz;
      }
    });

    // `t` returns the key itself when it cannot resolve it, so `t(key) || raw`
    // never reached its fallback and the page rendered the raw key.
    it('falls back to the raw label when a category has no translation', () => {
      parsedReleasesOverride.current = [
        {
          version: '2.0.0',
          releaseType: 'major',
          date: '2024-02-01',
          changes: [{ category: 'experimental', description: 'Something new' }],
        },
      ] as unknown as Release[];

      renderChangelogPage();

      expect(screen.getByText('experimental')).toBeInTheDocument();
    });

    it('falls back to the raw label when a release type has no translation', () => {
      parsedReleasesOverride.current = [
        {
          version: '2.0.0',
          releaseType: 'nightly',
          date: '2024-02-01',
          changes: [{ category: 'added', description: 'Something new' }],
        },
      ] as unknown as Release[];

      renderChangelogPage();

      expect(screen.getByText('nightly')).toBeInTheDocument();
    });

    it('renders the Nav component', () => {
      renderChangelogPage();

      expect(screen.getByTestId('nav')).toBeInTheDocument();
    });
  });

  describe('analytics', () => {
    const gtagCalls = (): unknown[][] => {
      const gtag = (window as GtagWindow).gtag;
      if (!vi.isMockFunction(gtag)) {
        throw new Error('window.gtag is not stubbed');
      }
      return gtag.mock.calls;
    };

    it('tracks changelog_version_open when a release version is opened', () => {
      renderChangelogPage();

      fireEvent.click(screen.getByText('v1.0.0'));

      expect(gtagCalls()).toContainEqual([
        'event',
        'changelog_version_open',
        { version: '1.0.0', release_type: 'major' },
      ]);
    });

    it('reports the version of the entry that was opened', () => {
      renderChangelogPage();

      fireEvent.click(screen.getByText('v0.9.1'));

      expect(gtagCalls()).toContainEqual([
        'event',
        'changelog_version_open',
        { version: '0.9.1', release_type: 'patch' },
      ]);
    });

    it('does not fire the event before any release is opened', () => {
      renderChangelogPage();

      expect(
        gtagCalls().filter((call) => call[1] === 'changelog_version_open')
      ).toHaveLength(0);
    });
  });
});
