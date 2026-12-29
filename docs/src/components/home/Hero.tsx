import { TiltHero } from '../film/TiltHero';
import { Link } from '../common/Link';
import { Typo } from '../common/Typo';
import { useI18n } from '../../contexts/I18nContext';

export const Hero: React.FC = () => {
  const { t } = useI18n();

  return (
    <TiltHero demo="page" alt={t('home.hero.pageAlt')} className="f-hero-home">
      <h1><Typo>{t('home.hero.title')}</Typo></h1>
      <div className="f-acts">
        <Link to="/docs/quick-start" className="btn btn-main">
          {t('home.hero.ctaGetStarted')}
        </Link>
        <Link to="/demo" className="btn btn-line">
          {t('home.hero.ctaTryItOut')}
        </Link>
      </div>
    </TiltHero>
  );
};
