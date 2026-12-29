import { Link } from '../../common/Link';
import { useI18n } from '../../../contexts/I18nContext';

export const MigrationBanner: React.FC = () => {
  const { t } = useI18n();

  return (
    <section className="hs s-wrap">
      <div className="mig">
        <div>
          <h2>{t('home.migrationCard.title')}</h2>
          <p>{t('home.migrationCard.text')}</p>
        </div>
        <Link to="/migration" className="btn btn-line">
          {t('home.migrationCard.viewGuide')}
        </Link>
      </div>
    </section>
  );
};
