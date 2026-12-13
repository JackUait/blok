// docs/src/components/api/ApiModuleBody.tsx
import React, { useEffect } from 'react';
import { Navigate, useLocation, useParams } from 'react-router';
import { ApiSection } from './ApiSection';
import { ApiPagination } from './ApiPagination';
import { Breadcrumbs } from './Breadcrumbs';
import { ToolSection } from '../tools/ToolSection';
import { PresetsContent } from '../../pages/PresetsPage';
import { ServerContent } from '../../pages/ServerPage';
import { useApiTranslations } from '../../hooks/useApiTranslations';
import { useToolsTranslations } from '../../hooks/useToolsTranslations';
import { useLocalizedHref } from '../../contexts/I18nContext';

export const ApiModuleBody: React.FC = () => {
  const { moduleId } = useParams<{ moduleId: string }>();
  const { hash } = useLocation();
  const localizedHref = useLocalizedHref();
  const { apiSections, sidebarSections } = useApiTranslations();
  const { toolSections } = useToolsTranslations();
  const section = apiSections.find((s) => s.id === moduleId);
  const tool = !section ? toolSections.find((s) => s.id === moduleId) : undefined;

  useEffect(() => {
    const id = hash.slice(1);
    if (!id) return;
    let raf = 0;
    let tries = 0;
    const tryScroll = () => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
        return;
      }
      if (tries < 20) {
        tries += 1;
        raf = requestAnimationFrame(tryScroll);
      }
    };
    raf = requestAnimationFrame(tryScroll);
    return () => cancelAnimationFrame(raf);
  }, [moduleId, hash]);

  // Translated labels, keyed by id across every group, so the pagination
  // component can look up a neighbor's label regardless of which group it's in.
  const labels: Record<string, string> = {};
  for (const group of sidebarSections) {
    for (const link of group.links) labels[link.id] = link.label;
  }

  const page = moduleId === 'presets' ? <PresetsContent /> : moduleId === 'server' ? <ServerContent /> : null;

  if (!section && !tool && !page) {
    return <Navigate to={localizedHref('/docs/quick-start')} replace />;
  }

  const currentId = section?.id ?? tool?.id ?? moduleId ?? '';
  const pageTitle = section?.title ?? tool?.title ?? labels[currentId];

  // Prev/Next is scoped to the current sidebar GROUP, not the full flattened
  // list — otherwise the chain silently threads Tutorial -> Concepts -> How-to
  // -> all ~20 reference modules -> all tools into one global sequence. At the
  // last item of a group, Next is simply absent rather than jumping into the
  // next group; that's the deliberate, tested boundary (see ApiModuleBody.test.tsx).
  const currentGroup = sidebarSections.find((group) => group.links.some((link) => link.id === currentId));
  const order = currentGroup ? currentGroup.links.map((link) => link.id) : [currentId];

  return (
    <div data-blok-testid="api-module-body">
      {/* One trail per PAGE, so it covers tool pages too. It cannot live inside
          ToolSection: the /tools index and the homepage tab strip render thirty
          of those on a single page. */}
      <Breadcrumbs currentId={currentId} pageTitle={pageTitle} />
      {section ? <ApiSection section={section} /> : tool ? <ToolSection section={tool} /> : page}
      <ApiPagination currentId={currentId} labels={labels} order={order} />
    </div>
  );
};
