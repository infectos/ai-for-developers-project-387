import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { step } from './workflow-step.mjs'

function gather(t, status) {
  const dir = mkdtempSync(`${tmpdir()}/review-`)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = `${dir}/repo`
  mkdirSync(`${cwd}/docs/adr`, { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q')
  function commit(value) {
    for (const file of ['GLOSSARY.md', 'README.md', 'docs/adr/1.md', 'REVIEW.md']) {
      writeFileSync(`${cwd}/${file}`, value)
    }
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', value)
    return git('rev-parse', 'HEAD')
  }
  const base = commit('original')
  const head = commit('proposed')
  git('checkout', '-q', base)
  const event = { pull_request: { base: { sha: base }, number: 18, body: 'Refs #9 and #16' } }
  writeFileSync(`${dir}/event`, JSON.stringify(event))
  writeFileSync(`${dir}/gh`, `#!/bin/bash
case "$*" in
  */issues/9) echo "gh: Error (HTTP $HTTP_STATUS)" >&2; exit 1 ;;
  */issues/16) echo '{"title":"CI"}' ;;
  *--paginate*) echo '[[]]' ;;
  */check-runs*) echo '{"check_runs":[]}' ;;
  */status) echo '{"statuses":[]}' ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', step('review', 'Gather PR evidence')], {
    cwd, encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'org/project',
      RUNNER_TEMP: dir, GITHUB_EVENT_PATH: `${dir}/event`, BASE_SHA: base, HEAD_SHA: head, HTTP_STATUS: status },
  })
  return { ...result, read: file => readFileSync(`${dir}/review/${file}`, 'utf8') }
}

for (const status of [404, 410]) {
  test(`review reports HTTP ${status} and continues to the next issue`, t => {
    const result = gather(t, status)
    assert.equal(result.status, 0, result.stderr)
    const { issues } = JSON.parse(result.read('context.json'))
    assert.equal(issues[0].unavailable, `HTTP ${status}`)
    assert.equal(issues[0].number, '9')
    assert.equal(issues[1].title, 'CI')
  })
}

for (const status of [401, 403, 500]) {
  test(`review stops on HTTP ${status}`, t => {
    const result = gather(t, status)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, new RegExp(`HTTP ${status}`))
  })
}

test('review distinguishes base rules from changes proposed in the PR', t => {
  const result = gather(t, 404)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.read('REVIEW.md'), 'original')
  for (const file of ['GLOSSARY.md', 'README.md', 'docs/adr/1.md']) {
    assert.equal(result.read(`source/${file}`), 'proposed')
    assert.equal(result.read(`base/${file}`), 'original')
  }
})
