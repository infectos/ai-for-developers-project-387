import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { step } from './workflow-step.mjs'

// Exercise the publishing job with a real bundle and a disposable local remote.
function publish(t, edit, item = 'pr') {
  const dir = mkdtempSync(`${tmpdir()}/guard-`)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { PATH: `${dir}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: dir, ITEM: item,
    BRANCH: 'work', GITHUB_OUTPUT: `${dir}/output`, GITHUB_EVENT_PATH: `${dir}/event` }
  const options = { cwd: dir, env, encoding: 'utf8' }
  const git = (...args) => execFileSync('git', args, options).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  const workflow = '.github/workflows/test.yml'
  const write = (path, text) => writeFileSync(`${dir}/${path}`, text)
  mkdirSync(`${dir}/.github/workflows`, { recursive: true })
  write(workflow, 'original')
  git('add', workflow)
  git('commit', '-qm', 'base')
  git('switch', '-qc', 'agent')
  const commit = () => git('commit', '-qam', 'change')
  edit({ git, workflow, write, commit })
  commit()
  mkdirSync(`${dir}/result`)
  git('bundle', 'create', 'result/changes.bundle', 'HEAD', '^main')
  git('switch', '-q', 'main')
  git('init', '--bare', '-q', 'remote')
  git('remote', 'add', 'origin', `${dir}/remote`)
  write('output', '')
  writeFileSync(`${dir}/gh`, '#!/bin/bash\nexit 1\n', { mode: 0o755 })
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c',
    step('opencode', 'Push commits and open or update the PR')], options)
  return { ...result, remote: git('ls-remote', 'origin', 'refs/heads/work'),
    output: readFileSync(env.GITHUB_OUTPUT, 'utf8') }
}

test('OpenCode cannot push edits to workflow files into an existing PR', t => {
  const result = publish(t, ({ write, workflow }) => write(workflow, 'modified'))
  assert.equal(result.remote, '')
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /\.github\/workflows/)
})

for (const [scenario, edit] of [
  ['creation', ({ git, write }) => {
    write('.github/workflows/new.yaml', 'new')
    git('add', '.github/workflows/new.yaml')
  }],
  ['deletion', ({ git, workflow }) => git('rm', '-q', workflow)],
  ['rename', ({ git, workflow }) => git('mv', workflow, 'moved.yml')],
  ['change followed by a revert', ({ write, workflow, commit }) => {
    write(workflow, 'modified')
    commit()
    write(workflow, 'original')
  }],
]) {
  test(`OpenCode blocks workflow ${scenario} before publishing an issue branch`, t => {
    const result = publish(t, edit, 'issue')
    assert.equal(result.remote, '')
    assert.notEqual(result.status, 0)
    assert.equal(result.output.trim(), 'workflow_blocked=true')
  })
}

test('OpenCode can publish an ordinary code change with unchanged workflows', t => {
  const result = publish(t, ({ git, write }) => {
    write('README.md', 'docs')
    git('add', 'README.md')
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.remote, /refs\/heads\/work$/)
})
