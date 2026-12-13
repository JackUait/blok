import { Navigate, useLocation } from 'react-router';
import { useLocalizedHref } from '../contexts/I18nContext';

// The page moved into the docs; keep old /server links, hash included, working.
const ServerRedirect = () => {
  const { hash } = useLocation();
  const localizedHref = useLocalizedHref();
  return <Navigate to={localizedHref(`/docs/server${hash}`)} replace />;
};

export default ServerRedirect;
