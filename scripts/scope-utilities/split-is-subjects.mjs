import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

/**
 * Chrome files each rule under a class, attribute or tag of its subject (the
 * part after the last combinator) and tries it only on elements that carry it.
 * It cannot file a subject like `:is([a], [b])`, so it tries that rule on every
 * element of the page. `[a], [b]` says the same and can be filed.
 *
 * The two differ in specificity (`:is()` takes its heaviest part) and in error
 * handling (one unknown selector voids a whole list, but not an `:is()`), so
 * only parts of equal weight, made of selectors every target knows, are split.
 */
const KNOWN_PSEUDOS = new Set([
  ':hover', ':focus', ':focus-visible', ':focus-within', ':active', ':disabled', ':checked', ':empty', ':root',
  ':first-child', ':last-child', ':only-child', ':nth-child', ':first-of-type', ':last-of-type', ':not', ':is', ':where',
]);

const byWeight = (a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2];

const weightOf = (selector) => {
  const total = [0, 0, 0];

  selector.each((node) => {
    if (node.type === 'id') {
      total[0] += 1;
    } else if (node.type === 'class' || node.type === 'attribute') {
      total[1] += 1;
    } else if (node.type === 'tag') {
      total[2] += 1;
    } else if (node.type === 'pseudo' && node.value !== ':where') {
      const heaviest = node.value === ':is' || node.value === ':not'
        ? node.nodes.map(weightOf).sort(byWeight)[0] ?? [0, 0, 0]
        : [0, 1, 0];

      heaviest.forEach((weight, index) => {
        total[index] += weight;
      });
    }
  });

  return total;
};

const some = (selector, test) => {
  let found = false;

  selector.walk((node) => {
    found ||= test(node);
  });

  return found;
};

const isKnown = (selector) => !some(selector, (node) => node.type === 'nesting' || node.type === 'comment'
  || (node.type === 'pseudo' && !KNOWN_PSEUDOS.has(node.value)));

const canSplit = (parts, index, subjectStart) => {
  if (new Set(parts.map((part) => weightOf(part).join())).size > 1 || !parts.every(isKnown)) {
    return false;
  }

  const hasCombinator = parts.some((part) => part.nodes.some((node) => node.type === 'combinator'));
  // A tag must stay the first piece of its compound.
  const hasTag = parts.some((part) => part.nodes.some((node) => node.type === 'tag' || node.type === 'universal'));

  return (index === 0 || !hasCombinator) && (index === subjectStart || !hasTag);
};

const splitOne = (selector) => {
  const { nodes } = selector;
  const subjectStart = nodes.findLastIndex((node) => node.type === 'combinator') + 1;
  const index = nodes.findIndex((node, at) => at >= subjectStart
    && node.type === 'pseudo' && node.value === ':is' && node.nodes.length > 1);

  if (index === -1 || !canSplit(nodes[index].nodes, index, subjectStart)) {
    return [selector];
  }

  return nodes[index].nodes.flatMap((part) => {
    const copy = selector.clone();
    const pieces = part.clone().nodes;

    // The space after a comma in the list would turn into a descendant combinator.
    pieces[0].spaces.before = '';
    copy.nodes.splice(index, 1, ...pieces);
    copy.nodes.forEach((node) => {
      node.parent = copy;
    });

    return splitOne(copy);
  });
};

const splitSelectorList = (text) => {
  const list = selectorParser().astSync(text);
  const parts = list.nodes.flatMap(splitOne);

  return parts.length === list.nodes.length ? text : parts.map((part) => String(part).trim()).join(', ');
};

/**
 * Splits `:is(a, b)` subjects of a compiled stylesheet into plain lists.
 * @param {string} css - compiled CSS
 * @returns {string} the same rules, in the same order
 */
export function splitIsSubjects(css) {
  const root = postcss.parse(css);

  root.walkRules((rule) => {
    const isNested = rule.parent.type === 'rule' || rule.nodes.some((node) => node.type === 'rule' || node.nodes !== undefined);

    if (!isNested && rule.selector.includes(':is(') && !/keyframes$/.test(rule.parent.name ?? '')) {
      rule.selector = splitSelectorList(rule.selector);
    }
  });

  return root.toString();
}
