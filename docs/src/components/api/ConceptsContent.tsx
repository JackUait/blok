import { Link } from "../common/Link";
import { CodeBlock } from "../common/CodeBlock";
import { Prose } from "../common/Prose";
import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { renderInline } from "./inline-code";

const BLOCK_SHAPE_CODE = `// Every block — whatever its type — is the same small object
{
  id: 'block-a1b2c3',              // unique, auto-generated
  type: 'paragraph',              // which tool renders it
  data: { text: 'Hello, world' }, // the tool's content
  tunes: {},                      // block-level settings (optional)
}`;

const BLOCK_TREE_CODE = `// A database block holds its rows as children.
// In saved JSON the hierarchy fields are named \`content\` and \`parent\`;
// on live Block objects (and the React BlockNode) the same links are
// exposed as \`contentIds\` and \`parentId\`.
{
  id: 'db-1',
  type: 'database',
  data: { schema: [/* columns */], views: [/* configs */] },
  content: ['row-1', 'row-2'], // its children
}

// A row is a block that points back to its parent
{
  id: 'row-1',
  type: 'database-row',
  parent: 'db-1',
  data: { properties: { status: 'Done', priority: 'High' } },
}`;

export const ConceptsContent: React.FC = () => {
  const { t } = useI18n();

  const exampleRows = ["paragraph", "database", "row", "page"] as const;
  const whyItems = ["operations", "serialization", "nesting"] as const;
  const decisionExamples = ["calendar", "comments", "toc", "embed"] as const;

  return (
    <div>
      <div className="d-intro">
        <Prose text={t("api.concepts.lead")} />
      </div>

      {/* The shape of a block */}
      <div className="d-sec">
        <h2><Typo>{t("api.concepts.shape.title")}</Typo></h2>
        <Prose text={t("api.concepts.shape.body")} className="d-prose" />
        <CodeBlock code={BLOCK_SHAPE_CODE} language="typescript" />
      </div>

      {/* Blocks form a tree */}
      <div className="d-sec">
        <h2><Typo>{t("api.concepts.tree.title")}</Typo></h2>
        <Prose text={t("api.concepts.tree.body")} className="d-prose" />
        <CodeBlock code={BLOCK_TREE_CODE} language="typescript" />
      </div>

      {/* The same idea, all the way up */}
      <div className="d-sec">
        <h2><Typo>{t("api.concepts.everywhere.title")}</Typo></h2>
        <Prose text={t("api.concepts.everywhere.body")} className="d-prose" />
        <div className="d-table">
          <table>
            <thead>
              <tr>
                <th>
                  {t("api.concepts.everywhere.thingHeader")}
                </th>
                <th>
                  <Typo>{t("api.concepts.everywhere.whyHeader")}</Typo>
                </th>
              </tr>
            </thead>
            <tbody>
              {exampleRows.map((row) => (
                <tr key={row}>
                  <td className="ink whitespace-nowrap">
                    <Typo>{t(`api.concepts.everywhere.rows.${row}.thing`)}</Typo>
                  </td>
                  <td>
                    {renderInline(t(`api.concepts.everywhere.rows.${row}.why`))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* What is not a block */}
      <div className="d-sec">
        <h2><Typo>{t("api.concepts.notBlocks.title")}</Typo></h2>
        <Prose text={t("api.concepts.notBlocks.body")} className="d-prose" />
      </div>

      {/* Why this matters to you */}
      <div className="d-sec">
        <h2><Typo>{t("api.concepts.why.title")}</Typo></h2>
        <Prose text={t("api.concepts.why.body")} className="d-prose" />
        <div className="d-cards">
          {whyItems.map((item) => (
            <div key={item} className="d-call">
              <p>
                <b className="d-call-title"><Typo>{t(`api.concepts.why.items.${item}.label`)}</Typo></b>
              </p>
              <p>
                {renderInline(t(`api.concepts.why.items.${item}.text`))}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Extending Blok? Ask one question */}
      <div className="d-call d-sec">
        <h2><Typo>{t("api.concepts.decision.title")}</Typo></h2>
        <Prose text={t("api.concepts.decision.body")} className="d-prose" />
        <ul className="d-list">
          {decisionExamples.map((example) => (
            <li key={example}>
              {renderInline(t(`api.concepts.decision.examples.${example}`))}
            </li>
          ))}
        </ul>
      </div>

      {/* Where to go next */}
      <p className="d-after">
        {t("api.concepts.next.intro")} {t("api.concepts.next.blocksPrefix")}{" "}
        <Link to="/docs/blocks-api" className="d-link">
          {t("api.concepts.next.blocksLink")}
        </Link>{" "}
        {t("api.concepts.next.blocksSuffix")}{" "}
        <Link to="/docs/block-data" className="d-link">
          {t("api.concepts.next.blockDataLink")}
        </Link>{" "}
        {t("api.concepts.next.blockDataSuffix")}
      </p>
    </div>
  );
};
