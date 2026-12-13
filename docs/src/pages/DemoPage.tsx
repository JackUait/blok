import { useState, useCallback, useRef } from 'react';
import { Nav } from '../components/layout/Nav';
import { PageMain } from '../components/layout/PageMain';
import { Footer } from '../components/layout/Footer';
import { EditorWrapper } from '../components/demo/EditorWrapper';
import { SettingsPanel } from '../components/demo/SettingsPanel';
import { loadEditorSettings, saveEditorSettings, type EditorSettings } from '../components/demo/editor-settings';
import { NAV_LINKS } from '../utils/constants';
import { useI18n } from '../contexts/I18nContext';
import { ShortcutKeys } from '../components/common/KeyIcon';
import { Link } from '../components/common/Link';
import { Typo } from '../components/common/Typo';
import { cn } from '@/lib/utils';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

/** The page's single h1 and how to use the editor below it. */
const DemoIntro: React.FC = () => {
  const { t } = useI18n();

  return (
    <div className="pg-head big">
      <h1>
        <Typo>{t('demo.title')}</Typo> <u className="ub">{t('demo.titleGradient')}</u>
      </h1>
      <p>
        <Typo>{t('demo.subtitle')}</Typo>
        <code className="pg-inline-code mx-1">{t('demo.subtitleCommand')}</code>
        <Typo>{t('demo.subtitleRest')}</Typo>
      </p>
    </div>
  );
};

const TIPS: { keys: string[]; labelKey: string }[] = [
  { keys: ['/'], labelKey: 'demo.tipOpenMenu' },
  { keys: ['Tab'], labelKey: 'demo.tipIndentList' },
  { keys: ['Ctrl', 'Z'], labelKey: 'demo.tipUndo' },
  { keys: ['Ctrl', 'B'], labelKey: 'demo.tipBoldText' },
];

/** The four keyboard shortcuts worth knowing before you start typing. */
const DemoTips: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      {TIPS.map(({ keys, labelKey }) => (
        <div key={labelKey} className="tile dm-tip">
          <span className="pg-chip"><ShortcutKeys keys={keys} /></span>
          <span><Typo>{t(labelKey)}</Typo></span>
        </div>
      ))}
    </>
  );
};

const HINTS = [
  {
    toy: 'yellow',
    titleKey: 'demo.hintInstantFeedbackTitle',
    descKey: 'demo.hintInstantFeedbackDesc',
    icon: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  },
  {
    toy: 'pink',
    titleKey: 'demo.hintCleanJsonTitle',
    descKey: 'demo.hintCleanJsonDesc',
    icon: (
      <>
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </>
    ),
  },
  {
    toy: 'green',
    titleKey: 'demo.hintBlockArchTitle',
    descKey: 'demo.hintBlockArchDesc',
    icon: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
  },
];

/** Three blocks on what the editor is, below the playground. */
const DemoHints: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      {HINTS.map(({ toy, titleKey, descKey, icon }) => (
        <div key={titleKey} className="tile pg-card pg-4 dm-hint" data-toy={toy} data-hint-card>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {icon}
          </svg>
          <div>
            <h3><Typo>{t(titleKey)}</Typo></h3>
            <p><Typo>{t(descKey)}</Typo></p>
          </div>
        </div>
      ))}
    </>
  );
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
  { to: '/docs/quick-start', labelKey: 'api.links.quickStart', descKey: 'demo.nextQuickStartDesc' },
  { to: '/docs/config', labelKey: 'api.links.configuration', descKey: 'demo.nextConfigDesc' },
  { to: '/docs/output-data', labelKey: 'api.links.outputData', descKey: 'demo.nextOutputDataDesc' },
  { to: '/docs/blok-editor', labelKey: 'api.sections.adapters', descKey: 'demo.nextAdaptersDesc' },
];

/** Prose the standalone /demo page carries even with JavaScript disabled. */
const DemoGuide: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      {/* `display: contents`: the region's parts sit on the page grid themselves. */}
      <section aria-labelledby="demo-try-heading" className="contents">
        <div className="b-sec wide">
          <h2 id="demo-try-heading"><Typo>{t('demo.tryTitle')}</Typo></h2>
        </div>
        {TRY_ITEMS.map(({ titleKey, descKey }, index) => (
          <div key={titleKey} className={cn('tile pg-card', index < 3 ? 'pg-4' : 'pg-6')}>
            <h3><Typo>{t(titleKey)}</Typo></h3>
            <p><Typo>{t(descKey)}</Typo></p>
          </div>
        ))}
      </section>

      <DemoHints />

      <section aria-labelledby="demo-next-heading" className="contents">
        <div className="b-sec wide">
          <h2 id="demo-next-heading"><Typo>{t('demo.nextTitle')}</Typo></h2>
        </div>
        {NEXT_LINKS.map(({ to, labelKey, descKey }) => (
          <Link key={to} to={to} className="tile pg-card pg-6 pg-link">
            <h3><Typo>{t(labelKey)}</Typo></h3>
            <span className="pg-desc block"><Typo>{t(descKey)}</Typo></span>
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
            <DemoTips />
            <DemoGuide />
          </div>
        </div>
        <SettingsPanel settings={editorSettings} onSettingsChange={handleSettingsChange} />
      </PageMain>
      <Footer />
    </>
  );
};
