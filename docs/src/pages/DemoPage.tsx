import { useState, useCallback, useRef } from 'react';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { ToyTray } from '../components/demo/ToyTray';
import { EditorWrapper } from '../components/demo/EditorWrapper';
import { SettingsPanel } from '../components/demo/SettingsPanel';
import { loadEditorSettings, saveEditorSettings, type EditorSettings } from '../components/demo/editor-settings';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { Link } from '../components/common/Link';
import { Typo } from '../components/common/Typo';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

/** The page's single h1. The editor opens the page, so it is for screen readers and crawlers only. */
const DemoIntro: React.FC = () => {
  const { t } = useI18n();

  return <h1 className="sr-only">{`${t('demo.title')} ${t('demo.titleGradient')}`}</h1>;
};

/** The five things the playground is actually for. */
const TRY_ITEMS = [
  { titleKey: 'demo.trySlashTitle', descKey: 'demo.trySlashDesc' },
  { titleKey: 'demo.tryDragTitle', descKey: 'demo.tryDragDesc' },
  { titleKey: 'demo.tryLayoutTitle', descKey: 'demo.tryLayoutDesc' },
  { titleKey: 'demo.tryReadOnlyTitle', descKey: 'demo.tryReadOnlyDesc' },
  { titleKey: 'demo.tryJsonTitle', descKey: 'demo.tryJsonDesc' },
];

/** Link labels come from the docs nav dictionary, so they can never drift. */
const NEXT_LINKS = [
  { to: '/docs/quick-start', labelKey: 'api.links.quickStart', descKey: 'demo.nextQuickStartDesc', flood: 'yellow' },
  { to: '/docs/config', labelKey: 'api.links.configuration', descKey: 'demo.nextConfigDesc', flood: 'blue' },
  { to: '/docs/output-data', labelKey: 'api.links.outputData', descKey: 'demo.nextOutputDataDesc', flood: 'orange' },
  { to: '/docs/blok-editor', labelKey: 'api.sections.adapters', descKey: 'demo.nextAdaptersDesc', flood: 'pink' },
];

/** Prose the standalone /demo page carries even with JavaScript disabled. */
const DemoGuide: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      {/* `display: contents`: the region's parts sit on the page grid themselves. */}
      <section aria-labelledby="demo-try-heading" className="contents">
        <div className="b-sec wide">
          <h2 id="demo-try-heading">
            {t('demo.tryTitleLead')} <u className="ub">{t('demo.tryTitleMark')}</u> {t('demo.tryTitleRest')}
          </h2>
        </div>
        <ToyTray items={TRY_ITEMS.map(({ titleKey, descKey }) => ({ title: t(titleKey), desc: t(descKey) }))} />
      </section>

      <section aria-labelledby="demo-next-heading" className="contents">
        <div className="b-sec wide">
          <h2 id="demo-next-heading">
            {t('demo.nextTitleLead')} <u className="ub">{t('demo.nextTitleMark')}</u>
          </h2>
        </div>
        {NEXT_LINKS.map(({ to, labelKey, descKey, flood }) => (
          <Link key={to} to={to} className="tile fl" data-flood={flood}>
            <span className="fl-ar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4.5 12h15M13.5 6l6 6-6 6" />
              </svg>
            </span>
            <div>
              <h3><Typo>{t(labelKey)}</Typo></h3>
              <span className="pg-desc block"><Typo>{t(descKey)}</Typo></span>
            </div>
          </Link>
        ))}
      </section>
    </>
  );
};

export const DemoPage: React.FC = () => {
  const { t } = useI18n();
  const [editorSettings, setEditorSettings] = useState(loadEditorSettings);
  // Mirrors the live settings so a change can be reported by name without
  // running the diff inside a state updater (React re-invokes those).
  const settingsRef = useRef(editorSettings);

  const handleSettingsChange = useCallback((settings: EditorSettings) => {
    const previous = settingsRef.current;
    const changed = (Object.keys(settings) as (keyof EditorSettings)[]).find(
      (key) => previous[key] !== settings[key]
    );

    if (changed !== undefined) {
      trackEvent(ANALYTICS_EVENTS.demoAction, {
        action: 'change_setting',
        setting: changed,
        // The placeholder is free-form user text — report that it changed, never what to.
        value: changed === 'placeholder' ? undefined : String(settings[changed]),
      });
    }

    settingsRef.current = settings;
    setEditorSettings(settings);
    saveEditorSettings(settings);
  }, []);

  const handleEditorReady = useCallback(() => {
    trackEvent(ANALYTICS_EVENTS.demoEditorReady);
  }, []);

  return (
    <>
      <Nav links={NAV_LINKS} />
      <PageMain>
        <div className="s-wrap">
          <div className="bento">
            <DemoIntro />
            {/* React never reconciles <noscript> children on the client, so this
                only ever renders in the prerendered file — which is exactly the
                copy a reader with JavaScript off is left with. */}
            <noscript>
              <div className="tile pg-card dm-note">
                <p>
                  <strong><Typo>{t('demo.noscriptTitle')}</Typo></strong>{' '}
                  <Typo>{t('demo.noscriptBody')}</Typo>{' '}
                  <Link to="/docs">
                    <Typo>{t('demo.noscriptLink')}</Typo>
                  </Link>
                </p>
              </div>
            </noscript>
            {/* The side padding keeps room for the block toolbar's ~60px gutter.
                The min-height (CSS) keeps the editor usable with prose above and
                below it. No max-width here: it would shrink this scroll box and
                clip the gutter. */}
            <div
              className="tile dm-stage overflow-auto px-6 pb-8 pt-10 sm:px-16"
              data-blok-testid="demo-editor-container"
            >
              <div className="mx-auto w-full max-w-6xl">
                <EditorWrapper settings={editorSettings} onEditorReady={handleEditorReady} />
              </div>
            </div>
            <DemoGuide />
          </div>
        </div>
        <SettingsPanel settings={editorSettings} onSettingsChange={handleSettingsChange} />
      </PageMain>
      <Footer />
    </>
  );
};
