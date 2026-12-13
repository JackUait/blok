import { Routes, Route, useLocation } from 'react-router';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Sidebar } from '../components/common/Sidebar';
import { FrameworkToggle } from '../components/common/FrameworkToggle';
import { MobileSectionNav } from '../components/common/MobileSectionNav';
import { OnThisPage, OnThisPageDropdown } from '../components/api/OnThisPage';
import { ApiModuleBody } from '../components/api/ApiModuleBody';
import { ApiIndexRedirect } from '../components/api/ApiIndexRedirect';
import { useApiTranslations } from '../hooks/useApiTranslations';
import { useI18n } from '../contexts/I18nContext';
import { splitLocalePath } from '../seo/locales';
import { NAV_LINKS } from '../utils/constants';
import { PresetsToc } from './PresetsPage';
import { ServerToc } from './ServerPage';

/** The API documentation body — sidebar + per-module content — without page chrome. */
export const ApiContent: React.FC = () => {
  const { locale } = useI18n();
  const { apiSections, sidebarSections } = useApiTranslations();
  const location = useLocation();

  // Active module id from the path: /docs/<id> -> <id>. Bare /docs is the hub,
  // which is no module — nothing in the nav is current and there is no TOC.
  // Split the locale-stripped path, so a prefixed tree still finds its module.
  const activeModule = splitLocalePath(location.pathname).path.split('/')[2] ?? '';
  const activeSection = apiSections.find((s) => s.id === activeModule);
  // These pages build their own "On this page" list from their sections.
  const pageToc = activeModule === 'presets' ? <PresetsToc /> : activeModule === 'server' ? <ServerToc /> : null;

  const sidebar = (
    <Sidebar
      key={`sidebar-${locale}`}
      sections={sidebarSections}
      activeSection={activeModule}
      variant="api"
      linkMode="route"
      buildHref={(id) => `/docs/${id}`}
      header={<FrameworkToggle />}
    />
  );

  // Shown by CSS only when the sidebar has no column.
  const narrowNav = (
    <div className="d-narrow d-main">
      <div className="d-fw-block">
        <FrameworkToggle />
      </div>
      <MobileSectionNav
        key={`mobile-nav-${locale}`}
        sections={sidebarSections}
        activeSection={activeModule}
        buildHref={(id) => `/docs/${id}`}
      />
    </div>
  );

  const routes = (
    <Routes>
      <Route index element={<ApiIndexRedirect />} />
      <Route path=":moduleId" element={<ApiModuleBody />} />
    </Routes>
  );

  // The hub is not an article: its blocks sit on the page beside the sidebar.
  if (activeModule === '') {
    return (
      <div className="s-wrap" data-blok-testid="api-docs">
        <div className="hub">
          {sidebar}
          <div className="d-main" data-blok-testid="api-main">
            {narrowNav}
            {routes}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="s-wrap d-grid" data-blok-testid="api-docs">
      {sidebar}
      <div className="d-main">
        {narrowNav}
        {activeSection && (
          <OnThisPageDropdown key={`toc-dropdown-${activeModule}`} section={activeSection} />
        )}
        <article className="d-art" data-blok-testid="api-main">
          {routes}
        </article>
      </div>
      {activeSection && <OnThisPage key={activeModule} section={activeSection} />}
      {pageToc}
    </div>
  );
};

export const ApiPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ApiContent />
    </PageMain>
    <Footer />
  </>
);
