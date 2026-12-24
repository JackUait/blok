// Measures the shutdown of a live agent: `copies N` repeats the case, `table FILE` prints the times.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , what, value] = process.argv;
const NAME = 'shutdown: SIGTERM with a live handle open';

if (what === 'copies') {
  const path = 'test/unit/mcp-conformance/fixtures/live.json';
  const file = JSON.parse(readFileSync(path, 'utf8'));
  const one = file.cases.find((c) => c.name.startsWith(NAME));

  file.cases = Array.from({ length: Number(value) }, (_, at) => ({ ...one, name: `${one.name} #${at + 1}` }));
  writeFileSync(path, JSON.stringify(file, null, 2));
} else {
  const rows = readFileSync(value, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).flatMap((marks) => {
    const own = marks.filter((mark) => mark.conn === marks[0].conn);
    const close = own.find((mark) => mark.what.startsWith('out op8'));

    return close === undefined ? [] : [{ own, close }];
  });
  const answers = [];
  const gone = [];

  rows.forEach(({ own, close }, at) => {
    const answer = own.find((mark) => mark.what.startsWith('in op8'));
    const left = own.find((mark) => mark.what === 'agent gone');

    if (answer !== undefined) answers.push(answer.at - close.at);
    if (left !== undefined) gone.push(left.at - close.at);
    console.log(`${at + 1}\t${answer === undefined ? 'NO ANSWER' : 'answered'}\t${own.map((mark) => `${(mark.at - close.at).toFixed(2)} ${mark.what}`).join(' | ')}`);
  });
  const spread = (times) => {
    const sorted = [...times].sort((a, b) => a - b);
    const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]?.toFixed(2);

    return `n ${sorted.length}, min ${at(0)}, half ${at(0.5)}, 90% ${at(0.9)}, max ${at(1)}`;
  };

  console.log(`SUMMARY closes ${rows.length}, answered ${answers.length}`);
  console.log(`SUMMARY ms from the agent's close to the host's answer: ${spread(answers)}`);
  console.log(`SUMMARY ms from the agent's close to the agent being gone: ${spread(gone)}`);
}
