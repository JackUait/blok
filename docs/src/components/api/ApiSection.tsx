import { useState } from "react";
import { CodeBlock } from "../common/CodeBlock";
import { ApiMethodCard } from "./ApiMethodCard";
import { ConceptsContent } from "./ConceptsContent";
import { TutorialContent } from "./TutorialContent";
import { HowToCustomToolContent } from "./HowToCustomToolContent";
import { DevOverrideSeamContent } from "./DevOverrideSeamContent";
import { TabSyncContent } from "./TabSyncContent";
import { EmbedSafetyContent } from "./EmbedSafetyContent";
import { AccessibilityContent } from "./AccessibilityContent";
import { EditorAccessNote } from "./EditorAccessNote";
import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { useFramework } from "../../contexts/FrameworkContext";
import {
  QUICK_START_SNIPPETS,
  CONFIG_SNIPPETS,
} from "../common/framework-snippets";
import { adaptExample } from "../common/framework-adapt";
import { getRouteMetadata } from "../../seo/route-metadata";
import { localizedPath } from "../../seo/locales";
import { lastModified } from "../../seo/lastmod";
import { generatePropertyId, generateOptionId } from "./api-anchors";
import { renderInline } from "./inline-code";
import { Prose } from "../common/Prose";
import { quickStartStepId } from "./OnThisPage";
import type { ApiSection as ApiSectionType } from "./api-data";
import type { PackageManager } from "../common/PackageManagerToggle";

interface ApiSectionProps {
  section: ApiSectionType;
}

const PACKAGE_NAME = "@bloklabs/core";

// Same repo the Footer's GitHub link points at — reused here rather than a
// new constant so both links always agree on where the source lives.
const REPO_URL = "https://github.com/JackUait/blok";

// One sensible source-file link per page type: customType pages each have a
// dedicated content component, everything else (the generic method/property/
// table reference pages) is authored in api-data.ts.
const EDIT_PATH_BY_CUSTOM_TYPE: Record<NonNullable<ApiSectionType["customType"]>, string> = {
  "quick-start": "docs/src/components/api/ApiSection.tsx",
  tutorial: "docs/src/components/api/TutorialContent.tsx",
  concepts: "docs/src/components/api/ConceptsContent.tsx",
  "how-to-custom-tool": "docs/src/components/api/HowToCustomToolContent.tsx",
  "tab-sync": "docs/src/components/api/TabSyncContent.tsx",
  "embed-safety": "docs/src/components/api/EmbedSafetyContent.tsx",
  "dev-override-seam": "docs/src/components/api/DevOverrideSeamContent.tsx",
  accessibility: "docs/src/components/api/AccessibilityContent.tsx",
};

const getEditPath = (section: ApiSectionType): string =>
  section.customType
    ? EDIT_PATH_BY_CUSTOM_TYPE[section.customType]
    : "docs/src/components/api/api-data.ts";

// Locale → toLocaleDateString locale tag, mirroring ChangelogPage.tsx's date
// formatting convention so "Last updated" dates read the same way site-wide.
const DATE_LOCALE_MAP: Record<string, string> = {
  en: "en-US",
};

const formatLastUpdated = (dateString: string, locale: string): string => {
  const date = new Date(dateString);
  return date.toLocaleDateString(DATE_LOCALE_MAP[locale] ?? "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    // The date is a calendar day; a local zone west of UTC would show the day before.
    timeZone: "UTC",
  });
};

const GitHubIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

/** The first question of the note is its title, as the lab sets it. */
const splitLeadQuestion = (text: string): [string, string] => {
  const end = text.indexOf("? ");
  return end === -1 ? ["", text] : [text.slice(0, end + 1), text.slice(end + 1)];
};

const QuickStartContent: React.FC = () => {
  const { t } = useI18n();
  const { framework } = useFramework();
  const [packageManager, setPackageManager] = useState<PackageManager>("yarn");

  const { container, create, save } = QUICK_START_SNIPPETS[framework];

  // The adapters are standalone packages peering on the core, so framework
  // users install both in one command.
  const installPackages = framework === "vanilla"
    ? PACKAGE_NAME
    : `${PACKAGE_NAME} @bloklabs/${framework}`;

  const getInstallCommand = (manager: PackageManager): string => {
    switch (manager) {
      case "yarn":
        return `yarn add ${installPackages}`;
      case "npm":
        return `npm install ${installPackages}`;
      case "bun":
        return `bun add ${installPackages}`;
      default:
        return `npm install ${installPackages}`;
    }
  };

  const steps = [
    {
      id: quickStartStepId('install'),
      title: t('api.quickStartSteps.install.title'),
      description: t('api.quickStartSteps.install.description'),
      code: (
        <>
          <CodeBlock
            code={getInstallCommand(packageManager)}
            language="bash"
            showPackageManagerToggle
            packageName={installPackages}
            onPackageManagerChange={setPackageManager}
          />
          {framework === 'solid' && (
            <p data-blok-testid="quick-start-solid-versions">
              {renderInline(t('api.quickStartSteps.install.solidVersions'))}
            </p>
          )}
        </>
      ),
    },
    {
      id: quickStartStepId('configure'),
      title: t('api.quickStartSteps.configure.title'),
      description: t('api.quickStartSteps.configure.description'),
      code: (
        <>
          {/* Vanilla only — `new Blok({ holder: 'editor' })` mounts into this
              element, so it has to exist on the page before the script below
              runs. The other frameworks manage their own mount point. */}
          {container && (
            <CodeBlock code={container.code} language={container.language} />
          )}
          <CodeBlock code={create.code} language={create.language} />
        </>
      ),
    },
    {
      id: quickStartStepId('save'),
      title: t('api.quickStartSteps.save.title'),
      description: t('api.quickStartSteps.save.description'),
      code: <CodeBlock code={save.code} language={save.language} />,
    },
  ];

  const [question, rest] = splitLeadQuestion(t('api.quickStart.troubleshooting'));

  return (
    <>
      <p className="d-intro">
        <Typo>{t('api.quickStart.lead')}</Typo>
      </p>
      {steps.map((step, index) => (
        <div key={step.id} className="d-step">
          <div className="d-num" data-n={(index + 1) % 5}>{index + 1}</div>
          <div>
            <h2 id={step.id}><Typo>{step.title}</Typo></h2>
            <p><Typo>{step.description}</Typo></p>
            {step.code}
          </div>
        </div>
      ))}
      {/* Closing checkpoint — confirms success and covers the most likely
          failure (the missing #editor container from the configure step
          above) so a stuck reader isn't left guessing. */}
      <div data-blok-testid="quick-start-checkpoint">
        <p className="d-after">
          <Typo>{t('api.quickStart.checkpoint')}</Typo>
        </p>
        {framework === 'vanilla' && (
          <div className="d-call">
            {question && <b>{question}</b>}
            {renderInline(rest)}
          </div>
        )}
      </div>
    </>
  );
};

const SectionHeader: React.FC<{ section: ApiSectionType }> = ({ section }) => {
  const { t, locale } = useI18n();
  // route-metadata.ts owns the real H1 copy ("Caret API: move, focus, and set
  // cursor position" rather than the bare module name). getRouteMetadata reads
  // the locale off the path, so it must be asked in the reader's own tree —
  // an unprefixed path always answers in English.
  const route = localizedPath(`/docs/${section.id}`, locale);
  const heading = getRouteMetadata(route)?.h1 ?? section.title;
  // Same ledger record as the sitemap and dateModified; none means no line.
  const lastUpdated = lastModified(route);

  return (
    <>
      <h1>
        <Typo>{heading}</Typo>
      </h1>
      {section.description && (
        <div className="d-lead"><Prose text={section.description} /></div>
      )}
      <p className="d-meta">
        {lastUpdated && (
          <span data-blok-testid="api-last-updated">
            <Typo>{t('api.lastUpdated')}</Typo> {formatLastUpdated(lastUpdated, locale)}
          </span>
        )}
        <a
          href={`${REPO_URL}/blob/main/${getEditPath(section)}`}
          target="_blank"
          rel="noopener noreferrer"
          data-blok-testid="api-edit-on-github"
        >
          <GitHubIcon />
          <Typo>{t('api.editOnGithub')}</Typo>
        </a>
      </p>
    </>
  );
};

/** The body of a page that is written by hand, keyed by its type. */
const CUSTOM_CONTENT: Record<NonNullable<ApiSectionType["customType"]>, React.FC> = {
  "quick-start": QuickStartContent,
  tutorial: TutorialContent,
  concepts: ConceptsContent,
  "how-to-custom-tool": HowToCustomToolContent,
  "tab-sync": TabSyncContent,
  "embed-safety": EmbedSafetyContent,
  "dev-override-seam": DevOverrideSeamContent,
  accessibility: AccessibilityContent,
};

export const ApiSection: React.FC<ApiSectionProps> = ({ section }) => {
  const { t } = useI18n();
  const { framework } = useFramework();

  // The Configuration page's lead example is the one place the core options are
  // shown being passed in, which differs per framework (constructor vs hook vs
  // component), so it uses the curated config snippet. Every other section-level
  // example is adapted to the active framework on the fly.
  const isConfig = section.id === "config";
  const sectionExample = isConfig
    ? CONFIG_SNIPPETS[framework]
    : section.example
      ? adaptExample(section.example, framework)
      : null;
  const exampleCode = sectionExample?.code;
  const exampleLanguage = sectionExample?.language ?? "typescript";

  if (section.customType) {
    const Content = CUSTOM_CONTENT[section.customType];
    return (
      <section id={section.id} data-blok-testid={section.id} aria-label={section.title}>
        <SectionHeader section={section} />
        <Content />
      </section>
    );
  }

  return (
    <section id={section.id} data-blok-testid={section.id} aria-label={section.title}>
      <SectionHeader section={section} />

      {section.methods && section.methods.length > 0 && (
        <>
          {/* The method examples below call into a live editor instance; show
              how the active framework hands you that reference. Skipped for
              useBlocks — its methods run on the hook's api handle, not the
              editor, so the note would mislead. */}
          {section.id !== "use-blocks" && <EditorAccessNote />}
          <div className="d-sec">
            <h2>{t('api.methods')}</h2>
            {section.methods.map((method, index) => (
              <ApiMethodCard key={index} method={method} sectionId={section.id} />
            ))}
          </div>
        </>
      )}

      {section.properties && section.properties.length > 0 && (
        <div className="d-sec">
          <h2>{t('api.properties')}</h2>
          <div className="d-table wide">
            <table>
              <thead>
                <tr>
                  <th>{t('api.property')}</th>
                  <th>{t('api.type')}</th>
                  <th>{t('api.description')}</th>
                </tr>
              </thead>
              <tbody>
                {section.properties.map((prop) => {
                  const propId = generatePropertyId(section.id, prop.name);
                  return (
                    <tr key={prop.name} id={propId} data-blok-testid={propId}>
                      <td>
                        <code>{prop.name}</code>
                      </td>
                      <td data-l={t('api.type')}>
                        <code>{prop.type}</code>
                      </td>
                      <td><Prose text={prop.description} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {exampleCode && (
        <div className="d-sec">
          <CodeBlock code={exampleCode} language={exampleLanguage} />
        </div>
      )}

      {section.table && section.table.length > 0 && (
        <div className="d-sec">
          <h2><Typo>{section.title}</Typo></h2>
          <div className="d-table wide">
            <table>
              <thead>
                <tr>
                  {section.id === "config" && <th>{t('api.option')}</th>}
                  <th>{section.id === "config" ? t('api.type') : t('api.property')}</th>
                  {section.id === "config" && <th>{t('api.default')}</th>}
                  <th>{t('api.description')}</th>
                </tr>
              </thead>
              <tbody>
                {section.table.map((row) => {
                  const optionId = generateOptionId(section.id, row.option);
                  return (
                    <tr key={row.option} id={optionId} data-blok-testid={optionId}>
                      <td>
                        <code>{row.option}</code>
                      </td>
                      <td data-l={section.id === "config" ? t('api.type') : undefined}>
                        <code>{row.type}</code>
                      </td>
                      {section.id === "config" && (
                        <td data-l={t('api.default')}>
                          <code>{row.default}</code>
                        </td>
                      )}
                      <td><Prose text={row.description} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
