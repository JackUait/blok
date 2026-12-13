import { Link } from '../../common/Link';
import { useI18n } from '../../../contexts/I18nContext';

/** The blue "Migrate from EditorJS" banner. */
export const MigrationBanner: React.FC = () => {
  const { t } = useI18n();

  return (
    <div className="tile t-mig" data-toy="blue">
      <div>
        <h2>{t('home.migrationCard.title')}</h2>
      </div>
      <div className="cta">
        <Link to="/migration" className="btn btn-paper">
          {t('home.migrationCard.viewGuide')}
        </Link>
        <a href="https://github.com/jackuait/blok/tree/main/codemod" target="_blank" rel="noopener noreferrer" className="btn btn-line">
          {t('home.migrationCard.viewCodemod')}
        </a>
      </div>
    </div>
  );
};
