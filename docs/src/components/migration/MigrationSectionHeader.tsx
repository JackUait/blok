import { Typo } from "../common/Typo";

interface MigrationSectionHeaderProps {
  /** 1-based step number. */
  step: number;
  title: string;
  description: string;
}

/**
 * Chapter header for a migration step. The number only shows where the step
 * rail is hidden (CSS, below 1024px): on desktop the rail already numbers the step.
 */
export const MigrationSectionHeader: React.FC<MigrationSectionHeaderProps> = ({
  step,
  title,
  description,
}) => (
  <header className="mr-h">
    <i aria-hidden className="pg-chip">{step}</i>
    <h2><Typo>{title}</Typo></h2>
    <p><Typo>{description}</Typo></p>
  </header>
);
