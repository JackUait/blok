import { ModuleIcon } from "./ModuleIcon";
import { GROUP_TITLES_EN } from "../api/api-nav";
import { SECTION_ICONS } from "../api/section-icons";
import { useI18n } from "../../contexts/I18nContext";
import type { SearchResult } from "@/types/search";

export type LaunchpadItem =
  | { kind: "query"; value: string }
  | { kind: "module"; module: string; count: number };

// Index modules are sidebar group titles; reuse the sidebar's icon for each.
const GROUP_KEY_BY_TITLE = new Map(
  Object.entries(GROUP_TITLES_EN).map(([key, title]) => [title, key]),
);

export const moduleIcon = (module: string): React.ReactNode => {
  const key = GROUP_KEY_BY_TITLE.get(module);
  return (key && SECTION_ICONS[key]) || <ModuleIcon module={module} size={17} />;
};

/** Index modules are English group titles; this shows them in the reader's language. */
export const useModuleTitle = (): ((module: string) => string) => {
  const { t } = useI18n();
  return (module) => {
    const key = GROUP_KEY_BY_TITLE.get(module);
    return key ? t(`api.sections.${key}`) : module;
  };
};

/** Methods, properties and options are code; pages and sections are prose. */
export const isCodeKind = (kind: SearchResult["kind"]): boolean =>
  kind === "method" || kind === "property" || kind === "option";

/** "blocks.insert(type?, data?)" → "blocks.insert()" for a one-line list row. */
export const shortTitle = (title: string): string => {
  const paren = title.indexOf("(");
  return paren === -1 ? title : `${title.slice(0, paren)}()`;
};

/** The search icon of the field and the suggestion rows. */
export const SearchGlass: React.FC = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </svg>
);

interface LaunchpadListProps {
  items: LaunchpadItem[];
  activeIndex: number;
  onPick: (item: LaunchpadItem) => void;
  onHover: (index: number) => void;
}

/** Before anything is typed: the suggested queries, a line, then every section with its size. */
export const LaunchpadList: React.FC<LaunchpadListProps> = ({
  items,
  activeIndex,
  onPick,
  onHover,
}) => {
  const { t } = useI18n();
  const moduleTitle = useModuleTitle();
  const firstModule = items.findIndex((item) => item.kind === "module");

  return (
    <div data-blok-testid="search-launchpad">
      {items.map((item, index) => {
        const common = {
          type: "button" as const,
          "data-selected": index === activeIndex,
          onClick: () => onPick(item),
          onMouseEnter: () => onHover(index),
          className: "sk-row",
        };

        return (
          <div key={item.kind === "query" ? `q-${item.value}` : `m-${item.module}`}>
            {index === 0 && <div className="sk-lbl">{t("search.suggested")}</div>}
            {index === firstModule && (
              <>
                {index > 0 && <div className="sk-sep" aria-hidden="true" />}
                <div className="sk-lbl">{t("search.sections")}</div>
              </>
            )}
            {item.kind === "query" ? (
              <button {...common} data-blok-testid="search-suggestion">
                <span className="sk-ic"><SearchGlass /></span>
                <span className="sk-tx sk-code">{item.value}</span>
              </button>
            ) : (
              <button {...common} data-blok-testid="search-module-tile" data-module={item.module}>
                <span className="sk-ic">{moduleIcon(item.module)}</span>
                <span className="sk-tx">{moduleTitle(item.module)}</span>
                <span className="sk-end">{item.count}</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
