import assert from 'node:assert/strict'
import test from 'node:test'
import { budget } from './budget.mjs'

const run = (id, attempt = 1, number = 7) => ({
  id, run_attempt: attempt, display_title: `OpenCode PR-${number}`,
  actor: { login: 'infectos' }, event: id % 2 ? 'issue_comment' : 'pull_request_review_comment',
})
const job = (attempt, conclusion = 'success', admitted = true) => ({
  name: 'agent', run_attempt: attempt, conclusion,
  steps: [{ name: 'Admit PR model', conclusion: admitted ? 'success' : 'skipped' }],
})

function check(runs, jobs, current = run(10)) {
  return budget('org/project', 7, current.id, current.run_attempt, (path, field) => {
    if (field === 'workflow_runs') return [...runs, current]
    assert.match(path, /jobs\?filter=all/)
    return jobs[path.split('/')[5]]
  })
}

test('general and inline commands share three admissions, the fourth is blocked', () => {
  const runs = []
  const jobs = {}
  for (let used = 0; used <= 3; used++) {
    assert.deepEqual(check(runs, jobs), { used, allowed: used < 3 })
    runs.push(run(used + 1))
    jobs[used + 1] = [job(1)]
  }
})

test('reruns count earlier admissions including timeout and cancellation, once per attempt', () => {
  const jobs = { 10: [job(1, 'cancelled'), job(2, 'timed_out'), job(2, 'timed_out')] }
  assert.deepEqual(check([], jobs, run(10, 3)), { used: 2, allowed: true })
  jobs[10].push(job(3))
  assert.deepEqual(check([], jobs, run(10, 4)), { used: 3, allowed: false })
})

test('other PRs, bots, reviews, skipped events and failed setup consume nothing', () => {
  const runs = [run(1, 1, 8), { ...run(2), actor: { login: 'github-actions[bot]' } },
    { ...run(3), event: 'pull_request' }, run(4), run(5), run(6)]
  const jobs = { 4: [job(1, 'skipped', false)], 5: [job(1, 'failure', false)], 6: [{ name: 'publish' }] }
  assert.deepEqual(check(runs, jobs), { used: 0, allowed: true })
})

test('editing the reply cannot restore an admission', () => {
  const previous = { ...run(1), body: 'edited report' }
  assert.equal(check([previous], { 1: [job(1, 'failure')] }).used, 1)
})

test('unavailable or incomplete history prevents admission', () => {
  assert.throws(() => budget('org/project', 7, 10, 1, () => { throw new Error('offline') }), /offline/)
  assert.throws(() => budget('org/project', 7, 10, 1, () => []), /missing/)
  assert.throws(() => check([run(1)], { 1: [job(undefined)] }), /Invalid/)
})
