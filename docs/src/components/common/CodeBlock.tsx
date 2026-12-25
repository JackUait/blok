import { useEffect, useRef, useState } from "react";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { ANALYTICS_EVENTS, trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { useI18n } from '../../contexts/I18nContext';
import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import {
  PackageManagerToggle,
  type PackageManager,
} from "./PackageManagerToggle";

interface CodeBlockProps {
  code: string;
  language?: string;
  copyLabel?: string;
  showPackageManagerToggle?: boolean;
  packageName?: string;
  onPackageManagerChange?: (manager: PackageManager) => void;
  /**
   * When embedded inside a parent surface (e.g. a window frame), drop the
   * block's own panel and language label so it blends into the host shell.
   * The code takes the host's text color. The host labels the block itself.
   */
  embedded?: boolean;
  /**
   * Sent as `copy_kind` on copy, so install copies can be told apart from
   * other snippets. Defaults to "install" when the package-manager toggle
   * shows, otherwise "snippet".
   */
  copyKind?: "install" | "snippet";
}

const getInstallCommand = (
  packageName: string,
  manager: PackageManager,
): string => {
  switch (manager) {
    case "yarn":
      return `yarn add ${packageName}`;
    case "npm":
      return `npm install ${packageName}`;
    case "bun":
      return `bun add ${packageName}`;
    default:
      return `npm install ${packageName}`;
  }
};

// Singleton highlighter instance
const highlighterState = {
  instance: null as HighlighterCore | null,
  initPromise: null as Promise<HighlighterCore> | null,
};

const getHighlighterInstance = (): HighlighterCore | null =>
  highlighterState.instance;
const setHighlighterInstance = (instance: HighlighterCore | null): void => {
  highlighterState.instance = instance;
};
const getInitPromise = (): Promise<HighlighterCore> | null =>
  highlighterState.initPromise;
const setInitPromise = (promise: Promise<HighlighterCore> | null): void => {
  highlighterState.initPromise = promise;
};

/**
 * Every language the docs render, and nothing else. Grammars are imported one
 * by one instead of through the `shiki` bundle entry, which would put all ~200
 * of them in the build (emacs-lisp alone is 780 KB) for the few we use.
 * `CodeBlock.languages.test.ts` keeps this list and the docs in sync.
 */
export const SUPPORTED_LANGUAGES = [
  "bash",
  "csharp",
  "go",
  "html",
  "javascript",
  "json",
  "svelte",
  "tsx",
  "typescript",
  "vue",
] as const;

// Display names for languages. Every entry is a product name, so none of them
// is translated; "bash" is missing on purpose — its label is a real word and
// comes from the catalogue instead.
const languageDisplayNames: Record<string, string> = {
  csharp: "C#",
  go: "Go",
  html: "HTML",
  javascript: "JavaScript",
  json: "JSON",
  svelte: "Svelte",
  tsx: "TSX",
  typescript: "TypeScript",
  vue: "Vue",
};

// One theme for both page themes: its colors are the `--shiki-*` variables
// that blocks-docs.css sets on `.d-code`. Three inks, as in the lab: keywords
// and tag names (bold there), quoted strings, comments. The rest is plain ink.
const CODE_THEME_NAME = "blocks";
const CODE_THEME: ThemeRegistration = {
  name: CODE_THEME_NAME,
  type: "light",
  colors: {
    "editor.foreground": "var(--shiki-foreground)",
    "editor.background": "var(--shiki-background)",
  },
  tokenColors: [
    {
      scope: [
        "keyword",
        "storage",
        "keyword.operator.new",
        "keyword.operator.expression",
        "entity.name.tag",
        "entity.name.command",
        "support.function.builtin.shell",
      ],
      settings: { foreground: "var(--shiki-token-keyword)" },
    },
    {
      scope: ["keyword.operator", "storage.type.function.arrow"],
      settings: { foreground: "var(--shiki-foreground)" },
    },
    {
      scope: ["string.quoted", "string.template", "string.regexp", "punctuation.definition.string"],
      settings: { foreground: "var(--shiki-token-string)" },
    },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "var(--shiki-token-comment)" },
    },
  ],
};

export const getHighlighter = async (): Promise<HighlighterCore> => {
  const highlighterInstance = getHighlighterInstance();

  if (highlighterInstance) {
    return highlighterInstance;
  }

  const initPromise = getInitPromise();
  if (!initPromise) {
    const newInitPromise = createHighlighterCore({
      themes: [CODE_THEME],
      // Listed one by one on purpose: a templated specifier is not statically
      // analysable, so the bundler would fall back to shipping every grammar.
      // Wrapped in thunks so the grammar modules are pulled in by shiki itself
      // rather than by building this options object.
      langs: [
        () => import("shiki/langs/bash.mjs"),
        () => import("shiki/langs/csharp.mjs"),
        () => import("shiki/langs/go.mjs"),
        () => import("shiki/langs/html.mjs"),
        () => import("shiki/langs/javascript.mjs"),
        () => import("shiki/langs/json.mjs"),
        () => import("shiki/langs/svelte.mjs"),
        () => import("shiki/langs/tsx.mjs"),
        () => import("shiki/langs/typescript.mjs"),
        () => import("shiki/langs/vue.mjs"),
      ],
      engine: createOnigurumaEngine(import("shiki/wasm")),
    }).then((highlighter) => {
      setHighlighterInstance(highlighter);
      return highlighter;
    });

    setInitPromise(newInitPromise);
    return newInitPromise;
  }

  return initPromise;
};

// Helper to create plain text HTML fallback (matches Shiki structure)
const createPlainTextHtml = (text: string): string => {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
  // Use same structure as Shiki output - pre.shiki > code
  return `<pre class="shiki"><code>${escaped}</code></pre>`;
};

export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  language = "bash",
  copyLabel,
  showPackageManagerToggle = false,
  packageName,
  onPackageManagerChange,
  embedded = false,
  copyKind,
}) => {
  const { copyToClipboard } = useCopyToClipboard();
  const { t } = useI18n();
  const actualCopyLabel = copyLabel ?? t('codeBlock.copy');
  const [copied, setCopied] = useState(false);
  const [packageManager, setPackageManager] = useState<PackageManager>("yarn");
  const bodyRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const hasPackageManagerToggle = Boolean(showPackageManagerToggle && packageName);

  // Compute the display code based on package manager selection
  const displayCode =
    showPackageManagerToggle && packageName
      ? getInstallCommand(packageName, packageManager)
      : code;

  // Initialize with plain text fallback immediately to prevent flash of empty content
  const [highlightedCode, setHighlightedCode] = useState<string>(() => createPlainTextHtml(displayCode));

  const handlePackageManagerChange = (manager: PackageManager) => {
    setPackageManager(manager);
    onPackageManagerChange?.(manager);
  };

  useEffect(() => {
    const highlight = async () => {
      try {
        const highlighter = await getHighlighter();
        const langKey = language.toLowerCase();
        const lang = highlighter.getLoadedLanguages().includes(langKey)
          ? langKey
          : "plaintext";

        const html = highlighter.codeToHtml(displayCode, {
          lang,
          theme: CODE_THEME_NAME,
        });

        setHighlightedCode(html);
      } catch {
        // Fallback to plain text if highlighting fails
        setHighlightedCode(createPlainTextHtml(displayCode));
      }
    };

    void highlight();
  }, [displayCode, language]);

  // Track horizontal overflow to fade the scroll edges
  useEffect(() => {
    // The highlighted <pre> is the scroller.
    const el = bodyRef.current?.querySelector("pre");
    if (!el) {
      return;
    }

    const updateEdges = () => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      setEdges({
        left: el.scrollLeft > 1,
        right: el.scrollLeft < maxScroll - 1,
      });
    };

    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateEdges)
        : null;
    observer?.observe(el);

    return () => {
      el.removeEventListener("scroll", updateEdges);
      observer?.disconnect();
    };
  }, [highlightedCode]);

  const handleCopy = async () => {
    const success = await copyToClipboard(displayCode);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      trackEvent(ANALYTICS_EVENTS.copyCode, {
        // Not `language`: gtag.js takes that as the user's language and drops it
        // from the event.
        code_language: language,
        // Only meaningful when the install-command toggle is on screen; omitted
        // (dropped by trackEvent) for plain code blocks.
        package_manager: hasPackageManagerToggle ? packageManager : undefined,
        copy_kind: copyKind ?? (hasPackageManagerToggle ? "install" : "snippet"),
      });
    }
  };

  const displayLanguage =
    language.toLowerCase() === "bash"
      ? t('codeBlock.terminal')
      : languageDisplayNames[language.toLowerCase()] || language;

  return (
    <div
      className={cn("code-block d-code", embedded && "embedded")}
      data-code-block
      data-blok-testid="code-block"
    >
      <div className="d-code-top">
        {hasPackageManagerToggle ? (
          <PackageManagerToggle onChange={handlePackageManagerChange} />
        ) : (
          !embedded && <span>{displayLanguage}</span>
        )}
        <button
          className="icon-btn"
          data-copy
          data-code={displayCode}
          data-blok-testid="code-copy-button"
          onClick={handleCopy}
          type="button"
          aria-label={copied ? t('codeBlock.copied') : actualCopyLabel}
        >
          {copied ? (
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m4.5 10.5 3.5 3.5 7.5-8" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
              <rect x="7" y="7" width="9.5" height="9.5" rx="2.2" />
              <path d="M4.6 12.5h-.4A1.7 1.7 0 0 1 2.5 10.8V4.2A1.7 1.7 0 0 1 4.2 2.5h6.6a1.7 1.7 0 0 1 1.7 1.7v.4" />
            </svg>
          )}
        </button>
      </div>
      <div className="d-code-body">
        <div ref={bodyRef} dangerouslySetInnerHTML={{ __html: highlightedCode }} />
        <div aria-hidden className={cn("d-code-edge l", edges.left && "on")} />
        <div aria-hidden className={cn("d-code-edge r", edges.right && "on")} />
      </div>
    </div>
  );
};
