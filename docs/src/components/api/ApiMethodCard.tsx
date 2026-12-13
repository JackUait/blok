import type { FC } from "react";
import type { ApiMethod } from "./api-data";
import { CodeBlock } from "../common/CodeBlock";
import { generateMethodId } from "./api-anchors";
import { useI18n } from "../../contexts/I18nContext";
import { useFramework } from "../../contexts/FrameworkContext";
import { adaptExample } from "../common/framework-adapt";
import { Typo } from "../common/Typo";
import { renderInline } from "./inline-code";
import { Prose } from "../common/Prose";
import { Badge } from "../ui/badge";

export interface ApiMethodCardProps {
  method: ApiMethod;
  sectionId: string;
}

/**
 * Card component for displaying an API method
 * Renders method signature, description, a "when to use" note, parameter
 * table, error list, deprecation badge, and code example
 */
export const ApiMethodCard: FC<ApiMethodCardProps> = ({ method, sectionId }) => {
  const { t } = useI18n();
  const { framework } = useFramework();
  const methodId = generateMethodId(sectionId, method.name);
  const example = method.example ? adaptExample(method.example, framework) : null;

  return (
    <div id={methodId} className="d-method" data-blok-testid="api-method-card">
      <div className="d-method-top">
        <h3>{method.name}</h3>
        <span className="d-tag">{method.returnType}</span>
        {(method.deprecated || method.deprecatedSince) && (
          <Badge variant="muted" data-blok-testid="api-method-deprecated-badge">
            <Typo>{t("api.deprecated")}</Typo>
          </Badge>
        )}
      </div>
      <div className="d-prose"><Prose text={method.description} /></div>
      {(method.deprecated || method.deprecatedSince) && (
        <p className="d-dep" data-blok-testid="api-method-deprecated">
          {method.deprecatedSince && (
            <>
              <Typo>{t("api.deprecatedSince")}</Typo> v{method.deprecatedSince}
              {method.replacedBy && " — "}
            </>
          )}
          {method.replacedBy && (
            <>
              <Typo>{t("api.useInstead")}</Typo>{" "}
              <a href={`#${generateMethodId(sectionId, method.replacedBy)}`} className="d-link">
                <code>{method.replacedBy}</code>
              </a>
            </>
          )}
        </p>
      )}
      {method.note && (
        <div className="d-call" data-blok-testid="api-method-note">
          <p className="d-lbl">
            <Typo>{t("api.whenToUse")}</Typo>
          </p>
          <div>
            <Prose text={method.note} />
          </div>
        </div>
      )}
      {method.params && method.params.length > 0 && (
        <div data-blok-testid="api-method-params">
          <p className="d-lbl d-lbl-gap">
            <Typo>{t("api.parameters")}</Typo>
          </p>
          <div className="d-table wide">
            <table>
              <thead>
                <tr>
                  <th>{t("api.parameter")}</th>
                  <th>{t("api.type")}</th>
                  <th>{t("api.required")}</th>
                  <th>{t("api.default")}</th>
                  <th>{t("api.description")}</th>
                </tr>
              </thead>
              <tbody>
                {method.params.map((param) => (
                  <tr key={param.name}>
                    <td>
                      <code>{param.name}</code>
                    </td>
                    <td data-l={t("api.type")}>
                      <code>{param.type}</code>
                    </td>
                    <td data-l={t("api.required")}>{param.required ? t("api.required") : "—"}</td>
                    <td data-l={t("api.default")}>
                      {param.default ? <code>{param.default}</code> : "—"}
                    </td>
                    <td><Prose text={param.description} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {method.errors && method.errors.length > 0 && (
        <div data-blok-testid="api-method-errors">
          <p className="d-lbl d-lbl-gap">
            <Typo>{t("api.errors")}</Typo>
          </p>
          <ul className="d-errs">
            {method.errors.map((error, index) => (
              <li key={index} className="d-call">
                <p><b>{renderInline(error.condition)}</b></p>
                {/* The literal thrown text, verbatim. Omitted where the failure
                    throws nothing. */}
                {error.message !== undefined && (
                  <p className="d-err-msg">{error.message}</p>
                )}
                <div>
                  <Prose text={error.resolution} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {example && <CodeBlock code={example.code} language={example.language} />}
    </div>
  );
};
