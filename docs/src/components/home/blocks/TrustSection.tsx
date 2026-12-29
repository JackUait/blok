import { useI18n } from '../../../contexts/I18nContext';

/** Who already runs on Blok, in one sentence. */
export const TrustSection: React.FC = () => {
  const { t } = useI18n();

  return (
    <section className="f-trust" data-blok-testid="trust-section">
      <div className="f-wrap">
        <blockquote>{t('home.trusted.quote')}</blockquote>
        <p>{t('home.trusted.stats')}</p>
      </div>
    </section>
  );
};
