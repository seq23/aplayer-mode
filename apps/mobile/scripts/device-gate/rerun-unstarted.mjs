#!/usr/bin/env node
// Re-runs a red "Device gate (Simulator)" run ONCE when its only fault is that GitHub never started some of its macOS
// jobs (annotation "The job was not acquired by Runner of type hosted even after multiple attempts"; macOS arm64
// capacity, 7-9 Dec 2026). Those jobs walked no journey, so the gate was never asked. Called by
// .github/workflows/device-gate-rerun.yml on the run's first attempt only.
// It never re-runs a journey that ran and failed: when any job that started is red, the run stays red as it is.
// Exit 0 with one line saying what it decided; exit 1 when GitHub could not be read (unknown, never "fine").
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const NOT_ACQUIRED = /job was not acquired by Runner/i;

/** jobs: [{ name, conclusion, steps, annotations }]. → { rerun, why } */
export function decide(jobs) {
  const unstarted = jobs.filter(j => ['cancelled', 'failure'].includes(j.conclusion) && j.steps === 0 && j.annotations.some(a => NOT_ACQUIRED.test(a)));
  // The merge job is red whenever a group sent no results, so it is judged by the groups, never on its own.
  const red = jobs.filter(j => !['success', 'skipped', 'neutral'].includes(j.conclusion) && !unstarted.includes(j) && !/(^|\/ )merge$/.test(j.name));
  if (!jobs.length) return { rerun: false, why: 'NAMED STOP [NO_JOBS] the run lists no jobs' };
  if (!unstarted.length) return { rerun: false, why: 'no job was left unstarted by GitHub: the red stands as the gate wrote it' };
  if (red.length) return { rerun: false, why: `a job that ran is red (${red.map(j => `${j.name}: ${j.conclusion}`).join(', ')}): the red stands; unstarted: ${unstarted.map(j => j.name).join(', ')}` };
  return { rerun: true, why: `GitHub never started ${unstarted.map(j => j.name).join(', ')} and every job that ran is green: re-running the failed jobs once` };
}

function gh(args) { return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }

function main([repo, runId, flag]) {
  if (!repo || !/^\d+$/.test(runId ?? '')) { console.error('usage: rerun-unstarted.mjs <owner/repo> <run id> [--dry-run]'); process.exit(2); }
  const run = JSON.parse(gh(['api', `repos/${repo}/actions/runs/${runId}`]));
  if (run.run_attempt !== 1) { console.log(`attempt ${run.run_attempt}: re-runs only follow a first attempt`); return; }
  const raw = JSON.parse(gh(['api', `repos/${repo}/actions/runs/${runId}/attempts/1/jobs?per_page=100`])).jobs;
  const jobs = raw.map(j => {
    const steps = (j.steps ?? []).length;
    const annotations = j.conclusion !== 'success' && steps === 0
      ? JSON.parse(gh(['api', `repos/${repo}/check-runs/${j.id}/annotations`])).map(a => a.message ?? '') : [];
    return { name: j.name, conclusion: j.conclusion, steps, annotations };
  });
  const d = decide(jobs);
  console.log(`${d.rerun ? 'RERUN' : 'NO RERUN'}: ${d.why}`);
  if (d.why.startsWith('NAMED STOP')) process.exit(1);
  if (d.rerun && flag !== '--dry-run') gh(['api', '-X', 'POST', `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(`NAMED STOP [GITHUB_UNREADABLE] ${(e.stderr || e.message || '').toString().slice(0, 300)}`); process.exit(1); }
}
