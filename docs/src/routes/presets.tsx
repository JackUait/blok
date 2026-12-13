import { Navigate, useLocation } from 'react-router';
import { useLocalizedHref } from '../contexts/I18nContext';

// The page moved into the docs; keep old /presets links, hash included, working.
const PresetsRedirect = () => {
  const { hash } = useLocation();
  const localizedHref = useLocalizedHref();
  return <Navigate to={localizedHref(`/docs/presets${hash}`)} replace />;
};

export default PresetsRedirect;
