import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { step } from './workflow-step.mjs'

function job(name, attempt, conclusion = 'success') {
  return { name, run_attempt: attempt, conclusion, html_url: `https://github.com/example/${name}/${attempt}` }
}

const original = [job('check', 1), job('browser-head', 1, 'failure')]
const body = '## Проверки\nРучная проверка\n\n<!-- quality:start -->\nold\n<!-- quality:end -->'

function link(t, pages, sha = 'current') {
  const dir = mkdtempSync(`${tmpdir()}/quality-`)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(`${dir}/pages`, JSON.stringify(pages.map(jobs => ({ jobs }))))
  writeFileSync(`${dir}/pr`, JSON.stringify({ head: { sha }, state: 'open', body }))
  writeFileSync(`${dir}/gh`, `#!/bin/bash
case "$*" in
  *"/actions/runs/20/jobs"*)
    if [[ $* == *"filter=all"* && $* == *--paginate* && $* == *--slurp* ]]; then
      cat "$RUNNER_TEMP/pages"
    fi ;;
  *PATCH*"/pulls/18"*) cat > "$RUNNER_TEMP/sent" ;;
  *"/pulls/18") cat "$RUNNER_TEMP/pr" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', step('quality', 'Link checks for the current PR head')], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_REPOSITORY: 'org/project',
      GITHUB_RUN_ID: '20', NUMBER: '18', HEAD_SHA: 'current' },
  })
  const sent = `${dir}/sent`
  return { ...result, body: existsSync(sent) ? JSON.parse(readFileSync(sent, 'utf8')).body : undefined }
}

test('a retry of publish-links alone keeps both results from the previous attempt', t => {
  const result = link(t, [[job('publish-links', 2)], original])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.body, /check\/1\) — success/)
  assert.match(result.body, /browser-head\/1\) — failure/)
  assert.match(result.body, /Ручная проверка/)
  assert.doesNotMatch(result.body, /old/)
})

test('browser retry replaces only its failed attempt across unordered pages', t => {
  const result = link(t, [[job('browser-head', 3)], original, [job('browser-head', 2, 'failure')]])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.body, /check\/1\) — success/)
  assert.match(result.body, /browser-head\/3\) — success/)
  assert.doesNotMatch(result.body, /failure/)
  assert.equal(result.body.match(/<!-- quality:start -->/g).length, 1)
})

test('incomplete history never overwrites the PR with just one link', t => {
  const result = link(t, [[job('browser-head', 2)]])
  assert.notEqual(result.status, 0)
  assert.equal(result.body, undefined)
})

test('an earlier head cannot update the PR', t => {
  const result = link(t, [original], 'newer')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.body, undefined)
})

test('unknown attempt cannot replace a previous result', t => {
  const result = link(t, [original, [job('browser-head', undefined)]])
  assert.notEqual(result.status, 0)
  assert.equal(result.body, undefined)
})
