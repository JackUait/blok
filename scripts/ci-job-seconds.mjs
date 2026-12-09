#!/usr/bin/env node
// Writes scripts/ci-job-seconds.json: the slowest time of each CI job over the
// last finished runs on main. ci-job-headroom-law.test.ts checks every job
// against its timeout-minutes with it. Refresh: node scripts/ci-job-seconds.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const OUTPUT = 'scripts/ci-job-seconds.json';
const RUNS = 30;
const EXPRESSION = /\\\$\\\{\\\{.*?\\\}\\\}/g;
// A cancelled job counts: at its time limit it is the slowest run, and
// cancelled early it is only shorter than it needed.
const RAN = new Set(['success', 'failure', 'cancelled']);

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A display name as a pattern. GitHub appends " (<matrix values>)" to a matrix
// job whose name has no expression.
const namePattern = (job) => {
  const name = escape(job.name).replace(EXPRESSION, '.+?');

  return job.strategy && name === escape(job.name) ? `${name}(?: \\(.+\\))?` : name;
};

export function jobLimits(ci, calledWorkflows) {
  return Object.values(ci.jobs).flatMap((job) => {
    if (!job.uses) {
      return [{ pattern: new RegExp(`^${namePattern(job)}$`), minutes: job['timeout-minutes'] }];
    }

    return Object.values(calledWorkflows[job.uses].jobs).map((called) => ({
      pattern: new RegExp(`^${namePattern(job)} / ${namePattern(called)}$`),
      minutes: called['timeout-minutes'],
    }));
  });
}

export function limitFor(name, limits) {
  const matches = limits.filter((limit) => limit.pattern.test(name));
  if (matches.length !== 1) {
    throw new Error(`"${name}" matches ${matches.length} CI jobs; refresh ${OUTPUT}`);
  }

  return matches[0].minutes;
}

// `runs` is newest first.
export function slowestSeconds(runs) {
  const current = new Set((runs[0] ?? []).map((job) => job.name));
  const slowest = {};
  for (const jobs of runs) {
    for (const job of jobs) {
      if (!current.has(job.name) || !RAN.has(job.conclusion) || !job.started_at || !job.completed_at) {
        continue;
      }
      const seconds = Math.round((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000);
      const entry = (slowest[job.name] ??= { seconds: 0, runs: 0 });
      entry.seconds = Math.max(entry.seconds, seconds);
      entry.runs += 1;
    }
  }

  return slowest;
}

// The jobs endpoint often answers 502 for large runs; a retry gets through.
const gh = (...args) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (error) {
      if (attempt === 5) {
        throw error;
      }
      execFileSync('sleep', [String(attempt * 3)]);
    }
  }
};

const main = () => {
  const runs = gh('run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push',
    '--status', 'completed', '--limit', String(RUNS), '--json', 'databaseId');
  const jobs = runs.map(({ databaseId }) =>
    gh('api', `repos/{owner}/{repo}/actions/runs/${databaseId}/jobs?per_page=100`).jobs);
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const limits = jobLimits(ci, { './.github/workflows/e2e.yml': parse(readFileSync('.github/workflows/e2e.yml', 'utf8')) });
  const slowest = Object.fromEntries(Object.entries(slowestSeconds(jobs))
    .filter(([name]) => limits.some((limit) => limit.pattern.test(name)))
    .sort(([a], [b]) => a.localeCompare(b)));

  writeFileSync(OUTPUT, `${JSON.stringify(slowest, null, 2)}\n`);
  console.log(`Wrote ${OUTPUT} from ${runs.length} runs.`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
