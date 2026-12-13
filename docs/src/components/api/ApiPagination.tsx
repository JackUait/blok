// docs/src/components/api/ApiPagination.tsx
import { Link } from '../common/Link';
import { useI18n } from '../../contexts/I18nContext';
import { Typo } from '../common/Typo';
import { MODULE_ORDER } from './api-nav';

interface ApiPaginationProps {
  currentId: string;
  labels: Record<string, string>;
  /** Linear page order; defaults to the API module order. */
  order?: string[];
}

export const ApiPagination: React.FC<ApiPaginationProps> = ({ currentId, labels, order = MODULE_ORDER }) => {
  const { t } = useI18n();
  const idx = order.indexOf(currentId);
  if (idx === -1) return null;
  const prev = idx > 0 ? order[idx - 1] : null;
  const next = idx < order.length - 1 ? order[idx + 1] : null;

  return (
    <nav className="d-next" aria-label={t('api.pagination.label')} data-blok-testid="api-pagination">
      {prev && (
        <Link to={`/docs/${prev}`} className="prev" data-blok-testid="api-pagination-prev">
          <small>{t('api.pagination.previous')}</small>
          <span><Typo>{labels[prev]}</Typo></span>
        </Link>
      )}
      {next && (
        <Link to={`/docs/${next}`} data-blok-testid="api-pagination-next">
          <small>{t('api.pagination.next')}</small>
          <span><Typo>{labels[next]}</Typo></span>
        </Link>
      )}
    </nav>
  );
};
