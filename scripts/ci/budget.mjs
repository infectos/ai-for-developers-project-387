import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const limit = 3

function history(path, field) {
  const output = execFileSync('gh', ['api', '--paginate', '--slurp', path], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const pages = JSON.parse(output)
  const items = pages.flatMap(page => page[field])
  if (items.length !== pages[0].total_count || new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error('Incomplete Actions history')
  }
  return items
}

// Each attempt can admit the model once. A publish-only rerun has no such step.
export function budget(repo, number, runId, attempt, read = history) {
  const actions = `repos/${repo}/actions`
  const runs = read(`${actions}/workflows/opencode.yml/runs?per_page=100`, 'workflow_runs')
    .filter(run => run.display_title === `OpenCode PR-${number}` && run.actor.login === 'infectos'
      && ['issue_comment', 'pull_request_review_comment'].includes(run.event))

  if (!runs.some(run => run.id === runId && run.run_attempt === attempt)) {
    throw new Error('Current attempt missing from Actions history')
  }

  let used = 0
  for (const run of runs) {
    if (!Number.isInteger(run.run_attempt) || run.run_attempt < 1) throw new Error('Missing attempt')
    if (run.id === runId && attempt === 1) continue
    const jobs = read(`${actions}/runs/${run.id}/jobs?filter=all&per_page=100`, 'jobs')
    const admitted = new Set()
    for (const job of jobs) {
      if (job.name !== 'agent' || job.conclusion === 'skipped') continue
      if (!Number.isInteger(job.run_attempt) || job.run_attempt > run.run_attempt) {
        throw new Error('Invalid job history')
      }
      if (run.id === runId && job.run_attempt === attempt) continue
      if (job.steps.some(step => step.name === 'Admit PR model' && step.conclusion === 'success')) {
        admitted.add(job.run_attempt)
      }
    }
    used += admitted.size
    if (used >= limit) return { used: limit, allowed: false }
  }
  return { used, allowed: true }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  const result = budget(env.GITHUB_REPOSITORY, env.NUMBER, Number(env.GITHUB_RUN_ID), Number(env.GITHUB_RUN_ATTEMPT))
  appendFileSync(env.GITHUB_OUTPUT, `allowed=${result.allowed}\nused=${result.used}\n`)
}
