#!/usr/bin/env node
// Prints why each job of this CI run attempt did not pass. Production
// Readiness runs it after a red verdict, which on its own names only a job
// and a result such as "cancelled".
import { fileURLToPath } from 'node:url';

const TIME_LIMIT = /exceeded the maximum execution time/;
// GitHub adds these to every failed or cancelled job; they say nothing new.
const NOISE = /^(Process completed with exit code \d+\.|The operation was canceled\.)$/;
const BAD = new Set(['failure', 'cancelled', 'timed_out']);

const MESSAGE_LENGTH = 160;

const oneLine = (message) => {
  const flat = message.replace(/\s+/g, ' ').trim();

  return flat.length > MESSAGE_LENGTH ? `${flat.slice(0, MESSAGE_LENGTH)}…` : flat;
};

const duration = (job) => {
  const seconds = Math.round((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000);

  return `${Math.floor(seconds / 60)}m${seconds % 60}s`;
};

export function describeFailedJobs(jobs, annotationsByJob) {
  return jobs
    .filter((job) => BAD.has(job.conclusion) && job.name !== 'Production Readiness')
    .map((job) => {
      const errors = (annotationsByJob[job.id] ?? [])
        .filter((annotation) => annotation.annotation_level === 'failure')
        .map((annotation) => oneLine(annotation.message));
      const stepName = (job.steps ?? []).find((step) => BAD.has(step.conclusion))?.name;
      const where = `${stepName ? ` in step "${stepName}"` : ''} after ${duration(job)}`;
      const limit = errors.find((message) => TIME_LIMIT.test(message));

      if (limit) {
        return `${job.name}: hit its time limit (${limit})${where}`;
      }
      if (job.conclusion !== 'failure') {
        return `${job.name}: cancelled, not by its time limit (a newer push, a manual cancel, or a lost runner)${where}`;
      }
      const detail = errors.filter((message) => !NOISE.test(message)).slice(0, 3).join(' | ');

      return `${job.name}: failed${where}${detail ? `: ${detail}` : ''}`;
    });
}

async function api(path) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) {
    throw new Error(`GET ${path}: HTTP ${response.status}`);
  }

  return response.json();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = process.env;
    const jobs = [];
    for (let page = 1; ; page++) {
      const batch = (await api(`actions/runs/${run}/attempts/${attempt}/jobs?per_page=100&page=${page}`)).jobs;
      jobs.push(...batch);
      if (batch.length < 100) {
        break;
      }
    }
    const annotations = {};
    for (const job of jobs.filter((candidate) => BAD.has(candidate.conclusion))) {
      annotations[job.id] = await api(`check-runs/${job.id}/annotations?per_page=100`);
    }
    for (const line of describeFailedJobs(jobs, annotations)) {
      console.log(`::error title=Why Production Readiness failed::${line}`);
    }
  } catch (error) {
    // The verdict already failed the job; a broken explanation must not hide it.
    console.log(`Could not explain the failed jobs: ${error.message}`);
  }
}
