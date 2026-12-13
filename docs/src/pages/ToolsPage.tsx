// docs/src/pages/ToolsPage.tsx
import { useEffect, useState, useCallback, useRef } from 'react';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { Sidebar } from '../components/common/Sidebar';
import { MobileSectionNav } from '../components/common/MobileSectionNav';
import { ToolSection } from '../components/tools/ToolSection';
import { useToolsTranslations } from '../hooks/useToolsTranslations';
import { NAV_LINKS } from '../utils/constants';

/** The block-tools documentation body — sidebar + tool sections. */
export const ToolsContent: React.FC = () => {
  const { toolSections, sidebarSections } = useToolsTranslations();

  const [activeSection, setActiveSection] = useState<string>(() => {
    const hash = window.location.hash.slice(1);
    return hash || 'paragraph';
  });
  const scrollTargetRef = useRef<string | null>(null);

  const scrollToHash = useCallback(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    requestAnimationFrame(() => {
      const target = document.getElementById(hash);
      if (target) {
        scrollTargetRef.current = hash;
        setActiveSection(hash);
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });
  }, []);

  useEffect(() => {
    scrollToHash();
    const handleHashChange = () => scrollToHash();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [scrollToHash]);

  useEffect(() => {
    const observerOptions = {
      root: null,
      rootMargin: '-16px 0px -100px 0px',
      threshold: 0.1,
    };

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          if (scrollTargetRef.current) {
            if (id === scrollTargetRef.current) {
              scrollTargetRef.current = null;
              setActiveSection(id);
            }
          } else {
            setActiveSection(id);
          }
        }
      }
    }, observerOptions);

    const sections = document.querySelectorAll('[data-blok-testid^="tools-section-"]');
    sections.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, [toolSections]);

  return (
    <div className="s-wrap d-grid" data-blok-testid="tools-docs">
      <Sidebar sections={sidebarSections} activeSection={activeSection} variant="tools" />
      <div className="d-main">
        <MobileSectionNav sections={sidebarSections} activeSection={activeSection} />
        <div className="d-main" data-blok-testid="tools-main">
          {toolSections.map((section) => (
            <article key={section.id} className="d-art">
              <ToolSection section={section} />
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};

export const ToolsPage: React.FC = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <ToolsContent />
    </PageMain>
    <Footer />
  </>
);
