import { forwardRef } from 'react';
import { Link as RouterLink, type LinkProps as RouterLinkProps } from 'react-router';
import { useLocalizedHref } from '../../contexts/I18nContext';

export interface LinkProps extends Omit<RouterLinkProps, 'to'> {
  /** A site-absolute path written as its English address, e.g. `/docs/table`. */
  to: string;
}

/**
 * The app's internal link: react-router's `<Link>` with the address mapped onto
 * the form it is served at.
 *
 * Import this instead of react-router's `Link` anywhere under `components/`,
 * `pages/` or `routes/`.
 */
export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ to, ...props }, ref) {
  const localizedHref = useLocalizedHref();

  return <RouterLink ref={ref} to={localizedHref(to)} {...props} />;
});
