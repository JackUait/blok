import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Hero } from '../components/home/Hero';
import { SaySection } from '../components/home/blocks/SaySection';
import { ViewsSection } from '../components/home/blocks/ViewsSection';
import { CellSection } from '../components/home/blocks/CellSection';
import { PartsSection } from '../components/home/blocks/PartsSection';
import { NumbersSection } from '../components/home/blocks/NumbersSection';
import { StackSection } from '../components/home/blocks/StackSection';
import { CompareSection } from '../components/home/blocks/CompareSection';
import { TrustSection } from '../components/home/blocks/TrustSection';
import { EndSection } from '../components/film/EndSection';
import { FilmPage } from '../components/film/FilmPage';
import { useLocalizedHref } from '../contexts/I18nContext';
import { NAV_LINKS } from '../utils/constants';

/** The home page once showed these pages as panels behind `/?view=`. Old links still arrive. */
const VIEW_PAGES: Record<string, string> = {
  docs: '/docs',
  playground: '/demo',
  demo: '/demo',
  migration: '/migration',
  changelog: '/changelog',
};

/** Sends an old `/?view=…` address to the page that panel became. */
const useOldViewRedirect = (): void => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const localizedHref = useLocalizedHref();
  const view = searchParams.get('view');
  const page = view !== null && Object.hasOwn(VIEW_PAGES, view) ? VIEW_PAGES[view] : undefined;

  // An effect, not <Navigate>: the prerendered file has no query, so hydration must render the page first.
  useEffect(() => {
    if (page === undefined) return;
    const rest = new URLSearchParams(searchParams);
    rest.delete('view');
    const search = rest.toString();
    void navigate({ pathname: localizedHref(page), search: search ? `?${search}` : '' }, { replace: true });
  }, [page, searchParams, navigate, localizedHref]);
};

export const HomePage: React.FC = () => {
  useOldViewRedirect();

  return (
    <>
      <Nav links={NAV_LINKS} />
      <PageMain>
        <FilmPage>
          <Hero />
          <SaySection />
          <ViewsSection />
          <CellSection />
          <PartsSection />
          <NumbersSection />
          <StackSection />
          <CompareSection />
          <TrustSection />
          <EndSection />
        </FilmPage>
      </PageMain>
      <Footer />
    </>
  );
};
