import { Link } from "../common/Link";
import { CodeBlock } from "../common/CodeBlock";
import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { useFramework } from "../../contexts/FrameworkContext";
import { adaptExample } from "../common/framework-adapt";
import { TUTORIAL_MOUNT_SNIPPETS } from "../common/framework-snippets";
import { Prose } from "../common/Prose";
import { BLOK_VERSION } from "../../utils/constants";

const SAVE_CODE = `const data = await editor.save();

console.log(data);
// {
//   time: 1719000000000,
//   blocks: [
//     { id: 'a1b2c3', type: 'paragraph', data: { text: 'Hello, Blok' } },
//   ],
//   version: '${BLOK_VERSION}', // the installed Blok package version
// }`;

const RENDER_CODE = `// On the next page load, hand the same object back:
await editor.render(data);`;

const TOOLS_CODE = `import { Blok } from '@bloklabs/core';
import { Header, List, Paragraph, Quote } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    paragraph: Paragraph, // keep the default block registered
    header: Header,
    list: List,
    quote: Quote,
  },
});`;

interface TutorialStep {
  key: string;
  /** Raw vanilla example adapted to the active framework, when the step has code. */
  code?: string;
  /** Optional payoff callout rendered under the step's code. */
  payoffKey?: string;
}

const STEPS: TutorialStep[] = [
  { key: "mount" },
  { key: "write" },
  { key: "save", code: SAVE_CODE, payoffKey: "api.tutorial.steps.save.payoff" },
  { key: "render", code: RENDER_CODE },
  { key: "tools", code: TOOLS_CODE },
];

export const TutorialContent: React.FC = () => {
  const { t } = useI18n();
  const { framework } = useFramework();

  const stepSnippet = (step: TutorialStep) => {
    if (step.key === "mount") {
      return TUTORIAL_MOUNT_SNIPPETS[framework];
    }
    return step.code ? adaptExample(step.code, framework) : null;
  };

  return (
    <div>
      <div className="d-intro">
        <Prose text={t("api.tutorial.lead")} />
      </div>

      <div>
        {STEPS.map((step, index) => {
          const snippet = stepSnippet(step);
          return (
            <div key={step.key} className="d-step">
              <div className="d-num" data-n={(index + 1) % 5}>{index + 1}</div>
              <div>
                <h2>
                  <Typo>{t(`api.tutorial.steps.${step.key}.title`)}</Typo>
                </h2>
                <div>
                  <Prose text={t(`api.tutorial.steps.${step.key}.body`)} />
                </div>
                {snippet && (
                  <CodeBlock code={snippet.code} language={snippet.language} />
                )}
                {step.payoffKey && (
                  <div className="d-call">
                    <Prose text={t(step.payoffKey)} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Checkpoint */}
      <div className="d-call d-sec">
        <h2>
          <Typo>{t("api.tutorial.checkpoint.title")}</Typo>
        </h2>
        <Prose text={t("api.tutorial.checkpoint.body")} />
      </div>

      {/* Where to go next */}
      <div className="d-sec">
        <h2>
          <Typo>{t("api.tutorial.next.title")}</Typo>
        </h2>
        <div className="d-cards" data-cols="2">
          <Link to="/docs/custom-block-tool" className="d-call">
            <b className="d-call-title">
              <Typo>{t("api.links.customBlockTool")}</Typo>
            </b>
            <span>
              <Typo>{t("api.tutorial.next.howTo")}</Typo>
            </span>
          </Link>
          <Link to="/docs/concepts" className="d-call">
            <b className="d-call-title">
              <Typo>{t("api.links.everythingIsABlock")}</Typo>
            </b>
            <span>
              <Typo>{t("api.tutorial.next.concepts")}</Typo>
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
};
