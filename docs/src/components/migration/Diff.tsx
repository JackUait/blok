import { useI18n } from "../../contexts/I18nContext";

interface DiffProps {
  removed: string;
  added: string;
}

/** A before/after pair as two diff lines. It is drawn for a dark block. */
export const Diff: React.FC<DiffProps> = ({ removed, added }) => {
  const { t } = useI18n();

  return (
    <div className="mg-code">
      <div className="dl-m">
        <span aria-label={t('migration.removed')}>−</span>
        <code>{removed}</code>
      </div>
      <div className="dl-p">
        <span aria-label={t('migration.added')}>+</span>
        <code>{added}</code>
      </div>
    </div>
  );
};
