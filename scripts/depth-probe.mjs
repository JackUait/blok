import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const sandbox = {};

runInContext(readFileSync('packages/server/go/internal/jsruntime/blok-server-runtime.js', 'utf8'), createContext(sandbox));
const outline = (levels, type) => JSON.stringify({ blocks: Array.from({ length: levels }, (_, i) => ({
  id: `n${i}`, parent: i === 0 ? null : `n${i - 1}`, type, data: { style: 'unordered', text: `level ${i}` },
})) });

for (const [op, type] of [['blocksToHtml', 'list'], ['blocksToHtml', 'toggle'], ['blocksToMarkdown', 'list']]) {
  let [good, bad, why] = [100, 20000, 'none up to 20000'];

  while (bad - good > 10) {
    const middle = Math.floor((good + bad) / 2);

    try {
      await sandbox.blokServerInvoke(op, outline(middle, type));
      good = middle;
    } catch (error) {
      [bad, why] = [middle, `${error.name}: ${error.message}`];
    }
  }
  console.log(`PROBE node (default stack) ${op} ${type}: ${good} levels, then ${why}`);
}
