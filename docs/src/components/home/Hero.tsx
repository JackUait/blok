import { Link } from '../common/Link';
import { Typo } from '../common/Typo';
import { useI18n } from '../../contexts/I18nContext';
import { BlokFace } from './BlokFace';

export const Hero: React.FC = () => {
  const { t } = useI18n();

  return (
    <section className="hero s-wrap" data-blok-testid="hero-content">
      <BlokFace />
      <h1><Typo>{t('home.hero.title')}</Typo></h1>
      <div className="hero-acts">
        <Link to="/docs/quick-start" className="btn btn-main">
          {t('home.hero.ctaGetStarted')}
        </Link>
        <Link to="/demo" className="btn btn-line">
          {t('home.hero.ctaTryItOut')}
        </Link>
      </div>
    </section>
  );
};
