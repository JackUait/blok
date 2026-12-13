import { MIGRATION_STEPS } from "./migration-data";
import { useI18n } from "../../contexts/I18nContext";
import { Typo } from "../common/Typo";

interface MigrationStepRailProps {
  /** Anchor id of the section currently in view. */
  activeId: string;
  className?: string;
}

type StepState = "done" | "active" | "todo";

const stateOf = (index: number, activeIndex: number): StepState => {
  if (index < activeIndex) {
    return "done";
  }

  return index === activeIndex ? "active" : "todo";
};

const CheckIcon: React.FC = () => (
  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
);

/**
 * Sticky list of the five migration steps. Scroll-spy drives which step is
 * active; everything above it reads as done, so the rail doubles as a
 * checklist you can see yourself moving through.
 */
export const MigrationStepRail: React.FC<MigrationStepRailProps> = ({ activeId, className }) => {
  const { t } = useI18n();
  const activeIndex = Math.max(0, MIGRATION_STEPS.findIndex((step) => step.id === activeId));

  return (
    <nav aria-label={t('migration.stepRailLabel')} className={className}>
      <ol>
        {MIGRATION_STEPS.map((step, index) => {
          const state = stateOf(index, activeIndex);

          return (
            <li key={step.id}>
              <a href={`#${step.id}`} data-state={state} aria-current={state === "active" ? "true" : undefined}>
                <i className="pg-chip">{state === "done" ? <CheckIcon /> : index + 1}</i>
                <span><Typo>{t(step.titleKey)}</Typo></span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
