import { Link } from '../components/common/Link';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { NAV_LINKS } from '../utils/constants';

/**
 * Real not-found page. It is prerendered to `/404/index.html` and copied to
 * `404.html` by the build script, which is the file GitHub Pages serves for any
 * path with no matching file — replacing the redirect stub that used to answer
 * every deep link with an empty 404 body.
 */
export const meta = () => [
  { title: 'Page not found — Blok' },
  { name: 'robots', content: 'noindex' },
];

const NotFoundPage = () => (
  <>
    <Nav links={NAV_LINKS} />
    <PageMain>
      <div className="s-wrap">
        <div className="bento">
          <div className="tile nf">
            <span className="pg-chip">404</span>
            <h1>
              Page <u className="ub">not found</u>
            </h1>
            <p>
              That URL does not exist. It may have moved, or the link that brought you here may be
              out of date.
            </p>
            <div className="cta">
              <Link to="/" className="btn btn-ink">
                Back to home
              </Link>
              <Link to="/docs/quick-start" className="btn btn-line">
                Read the docs
              </Link>
            </div>
          </div>
        </div>
      </div>
    </PageMain>
    <Footer />
  </>
);

export default NotFoundPage;
