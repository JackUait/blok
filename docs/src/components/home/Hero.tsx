import { useEffect, useRef, useState } from 'react';
import { Link } from '../common/Link';
import { CopyKey } from '../common/CopyKey';
import { useI18n } from '../../contexts/I18nContext';
import { BLOK_VERSION } from '../../utils/constants';
import { ToyBox } from './blocks/ToyBox';
import { heroScale } from './heroFit';
import { VERSIONS_URL, parseVersionsManifest } from '../../versioning/versions';

export const INSTALL_COMMAND = 'yarn add @bloklabs/core';

/** Must name the headline's font as blocks-hero.css sets it, or the fit runs on the fallback font. */
const HEADLINE_FONT = '600 55px Comfortaa';

const ChevronIcon = () => (
  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m8 6 4 4-4 4" />
  </svg>
);

const ArrowIcon = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10h11M11 5.5l4.5 4.5-4.5 4.5" />
  </svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
    <path d="M6.5 4.2v11.6l9-5.8z" />
  </svg>
);

const GitHubIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

/** The yellow tab hanging from the tile's top edge. It always names the newest release. */
const VersionTab: React.FC = () => {
  const { t } = useI18n();
  // This build's version first: on the root it is already the newest, so nothing changes.
  const [version, setVersion] = useState(BLOK_VERSION);

  useEffect(() => {
    let cancelled = false;
    fetch(VERSIONS_URL)
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => {
        const latest = parseVersionsManifest(json)?.latestRelease;
        if (!cancelled && latest) setVersion(latest);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    // A plain <a> to the root: an archived version's own changelog is not what is new.
    <a href="/changelog/" className="eyebrow tab">
      <b>{version}</b>
      {t('home.hero.tab')}
      <ChevronIcon />
    </a>
  );
};

/**
 * The headline: three lines in one size, the widest as wide as the tile's text.
 * The stylesheet sizes it from the headline's width, so it is right on first
 * paint and on resize. The effect only corrects the ratio for the font this
 * browser really drew.
 */
const Headline: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const h1 = ref.current;
    const fonts: FontFaceSet | undefined = document.fonts;
    if (!h1 || !fonts) return;

    const fit = () => {
      // Measured on the fallback font, the ratio would be wrong once the real one arrives.
      if (!h1.isConnected || !fonts.check(HEADLINE_FONT)) return;
      const lines = [...h1.querySelectorAll<HTMLElement>('.hl > i')];
      if (lines.length === 0) return;
      const scale = heroScale(
        lines.map((line) => line.getBoundingClientRect().width),
        parseFloat(getComputedStyle(lines[0]).fontSize),
      );
      if (scale !== null) h1.style.setProperty('--hero-k', String(scale));
    };

    fit();
    void fonts.ready.then(fit);
    fonts.addEventListener('loadingdone', fit);
    return () => fonts.removeEventListener('loadingdone', fit);
  }, []);

  return (
    <h1 ref={ref} className="poster" data-look="bar">
      <span className="hl">
        <i>{t('home.hero.line1')}</i>
      </span>{' '}
      <span className="hl">
        <i>{t('home.hero.line2')}</i>
      </span>{' '}
      <span className="hl">
        <i>
          {t('home.hero.line3')} <u className="ub">{t('home.hero.line3Mark')}</u>
        </i>
      </span>
    </h1>
  );
};

/** The hero's text tile and, beside it, the toy box above the install tile. */
export const Hero: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      <div className="tile t-head hh ends" data-blok-testid="hero-content">
        <VersionTab />
        <Headline />
        <div className="cta">
          <Link to="/docs/quick-start" className="btn btn-ink">
            {t('home.hero.ctaGetStarted')}
            <ArrowIcon />
          </Link>
          <Link to="/demo" className="btn btn-line">
            <PlayIcon />
            {t('home.hero.ctaTryItOut')}
          </Link>
          <span className="hh-note">
            <GitHubIcon />
            {t('home.hero.note')}
          </span>
        </div>
      </div>
      <div className="t-col" data-blok-testid="hero-column">
        {/* Shows as a plain dark tile until the toy box renders something into it. */}
        <div className="t-box-slot" data-blok-testid="hero-toybox-slot">
          <ToyBox />
        </div>
        <div className="tile t-inst" data-blok-testid="hero-install">
          <span className="in-cmd">
            <span className="p">$</span> {INSTALL_COMMAND}
            <i className="tcar" aria-hidden="true" />
          </span>
          <CopyKey text={INSTALL_COMMAND} />
        </div>
      </div>
    </>
  );
};
