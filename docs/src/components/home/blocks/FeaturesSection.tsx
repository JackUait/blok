import { useI18n } from '../../../contexts/I18nContext';
import { HomeSection } from '../HomeSection';

/** Blok's own icons, as the editor draws them. */
const ICONS = {
  check: <path d="M3.5 10.5l4 4 9-9" />,
  callout: (
    <>
      <rect x="3" y="4.5" width="14" height="11" rx="2.5" />
      <circle cx="6.75" cy="10" r="1.25" fill="currentColor" stroke="none" />
      <path d="M10.5 10H13.75" />
    </>
  ),
  play: <path d="M7 5.75V14.25L14.25 10Z" fill="currentColor" />,
  page: (
    <>
      <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" />
      <path d="M7.25 11.75h5.5M7.25 14.25h5.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="7" />
      <ellipse cx="10" cy="10" rx="3" ry="7" />
      <path d="M3 10h14" />
    </>
  ),
};

const Icon: React.FC<{ name: keyof typeof ICONS }> = ({ name }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
    {ICONS[name]}
  </svg>
);

const Pill: React.FC<{ hue: string; children: string }> = ({ hue, children }) => (
  <span className="pill" data-hue={hue}>{children}</span>
);

/** The small page on each cover. A drawing, hidden from screen readers, so its words stay in English. */
const CARDS: { id: string; hue: string; page: React.ReactNode }[] = [
  {
    id: 'text',
    hue: 'honey',
    page: (
      <>
        <b className="mini-title">Spring launch</b>
        The plan for <b>Atlas 2.0</b>.
        <div className="mini-row"><Icon name="check" />Book the launch call</div>
        <div className="mini-row"><Icon name="callout" />Freeze the build on the 26th.</div>
      </>
    ),
  },
  {
    id: 'databases',
    hue: 'sky',
    page: (
      <>
        <Pill hue="sky">Building</Pill>
        <div className="mini-row"><b>New onboarding flow</b></div>
        <div className="mini-row"><Pill hue="orchid">Design</Pill><Pill hue="tang">Mobile</Pill></div>
        <div className="mini-row"><b>Offline mode</b></div>
      </>
    ),
  },
  {
    id: 'tables',
    hue: 'fern',
    page: (
      <table>
        <tbody>
          <tr><td><b>Plan</b></td><td><b>Seats</b></td><td><b>Price</b></td></tr>
          <tr><td>Free</td><td>Up to 3</td><td>$0</td></tr>
          <tr><td>Team</td><td>Up to 50</td><td>$8 a seat</td></tr>
        </tbody>
      </table>
    ),
  },
  {
    id: 'files',
    hue: 'berry',
    page: (
      <>
        <div className="mini-row"><Icon name="play" />Demo video</div>
        <div className="mini-row"><Icon name="page" />Press kit</div>
        <div className="mini-row"><Icon name="globe" />Figma link</div>
      </>
    ),
  },
  {
    id: 'together',
    hue: 'orchid',
    page: (
      <>
        <b className="mini-title">Launch email</b>
        We ship on <Pill hue="orchid">Grace</Pill>
        <br />
        the new onboarding <Pill hue="sky">Alan</Pill>
      </>
    ),
  },
  {
    id: 'ai',
    hue: 'iris',
    page: (
      <>
        <b>Hand it to Blok</b>
        <div className="mini-row">What’s the plan?</div>
        <div className="mini-row"><Pill hue="iris">Make it shorter</Pill></div>
      </>
    ),
  },
];

const NUMBERS = ['blocks', 'languages', 'views'];

export const FeaturesSection: React.FC = () => {
  const { t } = useI18n();

  return (
    <HomeSection title={t('home.features.title')}>
      <div className="fc-grid">
        {CARDS.map(({ id, hue, page }) => (
          <article key={id} className="tile fc" data-hue={hue}>
            <div className="fc-cover" aria-hidden="true">
              <div className="mini">{page}</div>
            </div>
            <div className="fc-text">
              <h3>{t(`home.features.cards.${id}.title`)}</h3>
              <p>{t(`home.features.cards.${id}.text`)}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="nums">
        {NUMBERS.map((id) => (
          <div key={id} data-blok-testid={`number-${id}`}>
            <b>{t(`home.features.${id}Value`)}</b> <span>{t(`home.features.${id}Label`)}</span>
          </div>
        ))}
      </div>
    </HomeSection>
  );
};
