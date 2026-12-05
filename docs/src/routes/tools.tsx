import { Navigate, useLocation } from 'react-router';
import { useLocalizedHref } from '../contexts/I18nContext';

// Tools moved into the general docs page; keep old /tools links working.
const ToolsRedirect = () => {
  const { hash } = useLocation();
  const localizedHref = useLocalizedHref();
  const id = hash.replace(/^#/, '');
  return <Navigate to={localizedHref(id ? `/docs/${id}` : '/docs/paragraph')} replace />;
};

export default ToolsRedirect;
