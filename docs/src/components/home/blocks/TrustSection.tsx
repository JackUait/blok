import { Link } from '../../common/Link';
import { Typo } from '../../common/Typo';
import { useI18n } from '../../../contexts/I18nContext';

/** The Dodo Brands pinwheel in its brand colors, without the wordmark. */
const DodoMark: React.FC = () => (
  <svg className="tr-logo" viewBox="0 0 34 36" fill="none" aria-hidden="true">
    <path d="M4.81641 25.582v1.9617c0 1.9432 1.38908 3.058 3.06577 3.058H9.03872V25.582H4.81641z" fill="#ff9f6b" />
    <path d="M29.2664 17.7506c0-2.014-.3977-3.8556-1.1229-5.4723C27.1614 11.6162 26.0691 11.0896 24.8942 10.7139 24.986 11.3637 25.0349 12.0381 25.0349 12.731c0 7.6465-5.6848 12.854-13.0861 12.854H9.03906v5.0197H16.1833C23.5816 30.6016 29.2664 25.3941 29.2664 17.7506z" fill="#ff7d11" />
    <path d="M7.88236 5.01967H16.1832c2.9281.0 5.5869.803760000000001 7.7317 2.24191C21.9078 2.7716 17.3918.0 11.9517.0H3.6478C1.97111.0.582031 1.24106.582031 3.18117V22.5238c0 1.9432 1.389079 3.058 3.065769 3.058H4.81353V8.20084C4.81659 6.26072 6.20567 5.01967 7.88236 5.01967z" fill="#fd886d" />
    <path d="M9.03872 13.2129c0-1.9432 1.38908-3.1811 3.06578-3.1811h8.3039c1.5879.0 3.0964.2371 4.4885.6836C24.7225 9.48052 24.389 8.32569 23.9147 7.26633 21.7699 5.8251 19.1111 5.02441 16.183 5.02441H7.88218c-1.67669.0-3.06577 1.24106-3.06577 3.18118V25.5866H9.04178V13.2129H9.03872z" fill="#fe6e42" />
    <path d="M12.1048 10.0294c-1.6767.0-3.06574 1.2411-3.06574 3.1812V25.5812H11.9488c7.4013.0 13.0861-5.2075 13.0861-12.8541C25.0349 12.0342 24.986 11.3598 24.8942 10.71c-1.3922-.4465-2.9006-.6836-4.4885-.6836H12.1048V10.0294z" fill="#f95611" />
    <path d="M28.1466 12.2773C28.8717 13.8941 29.2695 15.7357 29.2695 17.7497c0 7.6465-5.6849 12.854-13.0862 12.854H9.03906v1.3366c0 1.9432 1.38904 3.058 3.06574 3.058h8.3039c7.4013.0 13.0862-5.1398 13.0862-12.5461.0-4.5947-2.0745-7.9761-5.3483-10.1749z" fill="url(#paint0_linear_63628_2204)" />
    <path d="M28.1495 12.2783C27.2224 10.2058 25.7599 8.4997 23.918 7.26172 24.3922 8.32108 24.7257 9.47591 24.9001 10.7108 26.075 11.0896 27.1673 11.6162 28.1495 12.2783z" fill="#ff9f6b" />
    <defs>
      <linearGradient gradientUnits="userSpaceOnUse" id="paint0_linear_63628_2204" x1="9.03995" x2="33.4939" y1="23.6363" y2="23.6363">
        <stop stopColor="#ffb738" />
        <stop offset="1" stopColor="#fbad18" />
      </linearGradient>
    </defs>
  </svg>
);

const numColor = (token: string): React.CSSProperties => {
  const vars: Record<string, string> = { '--c': `var(${token})` };

  return vars;
};

/** The "Companies that trust us" heading, the Dodo Brands quote block and the contact strip. */
export const TrustSection: React.FC = () => {
  const { t } = useI18n();

  return (
    <>
      <div className="b-sec">
        <h2>{t('home.trusted.title')} <u className="ub">{t('home.trusted.titleMark')}</u> {t('home.trusted.titleEnd')}</h2>
      </div>
      <div className="tile tr-dodo">
        <div>
          <blockquote>
            {t('home.trusted.quote')}
          </blockquote>
          <div className="tr-row">
            <div className="tr-who">
              <span className="tr-plate">
                <DodoMark />
              </span>
              <div>
                <b>Dodo Brands</b>
                <span>{t('home.trusted.tagline')}</span>
              </div>
            </div>
            <Link to="/demo" className="btn">
              {t('home.trusted.cta')}
            </Link>
          </div>
        </div>
        <div className="tr-nums">
          <div style={numColor('--dodo-yellow')}>
            <b>{t('home.trusted.statCountriesValue')}</b>
            <span>{t('home.trusted.statCountriesLabel')}</span>
          </div>
          <div style={numColor('--dodo-peach')}>
            <b>{t('home.trusted.statStoresValue')}</b>
            <span>{t('home.trusted.statStoresLabel')}</span>
          </div>
        </div>
      </div>
      <div className="tile tr-strip">
        <div>
          <h3>{t('home.trusted.contactTitle')}</h3>
          <p>
            <Typo>{t('home.trusted.contactLead')}</Typo>
          </p>
        </div>
        <div className="cta">
          <a href="https://t.me/jackuait" target="_blank" rel="noopener noreferrer" className="btn btn-ink">
            {t('home.trusted.contactTelegram')}
          </a>
          <a href="mailto:jackuait@gmail.com?subject=Blok%20for%20our%20team" className="btn btn-line">
            {t('home.trusted.contactEmail')}
          </a>
        </div>
      </div>
    </>
  );
};
