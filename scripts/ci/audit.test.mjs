import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { step } from './workflow-step.mjs'

const url = 'https://example.org/'
const id = 'meta-description'
const answer = { id, problem: 'Нет описания', fix: 'Добавить описание', duplicate: null }
const journal = { number: 22, title: 'Журнал' }

function report(score = 0) {
  const categories = {}
  for (const key of ['seo', 'performance', 'accessibility', 'best-practices']) {
    categories[key] = { score: 1, auditRefs: [{ id: key === 'seo' ? id : 'other', weight: 1 }] }
  }
  return { requestedUrl: url, categories, audits: { [id]: { id, score }, other: { id: 'other', score: 1 } } }
}

function fixture(t) {
  const root = mkdtempSync(`${tmpdir()}/audit-`)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = `${root}/lighthouse`
  mkdirSync(dir)
  const env = { PATH: `${root}:${process.env.PATH}`, RUNNER_TEMP: root, APP_URL: url, ARTIFACT_URL: 'https://example.org/artifacts/42',
    GITHUB_WORKSPACE: process.cwd(), GITHUB_REPOSITORY: 'owner/calendar', GITHUB_RUN_ID: '456', GITHUB_SERVER_URL: 'https://github.com',
    AUDIT_ISSUE_NUMBER: '22', MODE: 'live', SOURCE_RUN: '123' }
  const write = (name, data) => writeFileSync(`${dir}/${name}.json`, JSON.stringify(data))
  const read = name => JSON.parse(readFileSync(`${dir}/${name}.json`))
  const stub = (name, text) => writeFileSync(`${root}/${name}`, '#!/bin/bash\nset -eu\n' + text, { mode: 0o755 })
  stub('gh', `
    cd "$RUNNER_TEMP/lighthouse"
    test "$1" = api
    case "$2" in
      'repos/owner/calendar/issues?state=all&per_page=100'|*/issues/22/comments?per_page=100)
        test "$3 $4" = "--paginate --slurp"
        if [[ "$2" == */comments* ]]; then cat comments.json; else cat issues.json; fi ;;
      */actions/runs/123) cat source.json ;;
      */issues|*/issues/22/comments|*/issues/comments/91)
        test "$3 $5 $6" = "--method --input -"
        node -e 'const data = JSON.parse(require("node:fs").readFileSync(0))
          console.log(JSON.stringify({ ...data, path: process.argv[1], method: process.argv[2] }))' "$2" "$4" >> writes
        echo '{"number":31}' ;;
      *) exit 1 ;;
    esac`)
  writeFileSync(`${dir}/writes`, '')
  const writes = () => readFileSync(`${dir}/writes`, 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x))
  write('issues', [[journal], []])
  write('comments', [[]])
  write('page.report', report())
  write('result', answer)
  function run(command, success = true) {
    const [program, args] = command.includes(' ')
      ? ['bash', ['-eo', 'pipefail', '-c', step('audit', command)]]
      : ['node', ['scripts/ci/audit.mjs', command]]
    const result = spawnSync(program, args, { env, encoding: 'utf8' })
    assert.equal(result.status === 0, success, command + '\n' + result.stderr)
  }
  return { write, read, writes, run, env, stub }
}

test('live sends failed checks to OpenCode and publishes one labelled issue and a journal link', t => {
  const { run, read, writes, stub } = fixture(t)
  run('prepare')
  assert.deepEqual(read('context').failures.map(a => a.id), [id])
  stub('opencode', `grep -F 'Допустимые значения id: ["meta-description"]' >/dev/null
    echo '${JSON.stringify({ type: 'text', part: { text: JSON.stringify(answer) } })}'`)
  run('Analyze Lighthouse report')
  run('publish')
  const [issue, log] = writes()
  assert.deepEqual(issue.labels, ['needs-triage'])
  assert.ok(issue.body.includes('https://example.org/artifacts/42'))
  assert.ok(log.body.includes('https://example.org/artifacts/42'))
  assert.match(issue.body, /<!-- lighthouse:example.org\/:meta-description -->/)
  for (const text of [url, answer.problem, answer.fix, 'score 0', '/actions/runs/456']) assert.ok(issue.body.includes(text))
  assert.equal(log.path, 'repos/owner/calendar/issues/22/comments')
  assert.match(log.body, /Создана задача.*issues\/31/)
})

test('Lighthouse details support keyed insight objects and lists of affected items', t => {
  const { run, write, read } = fixture(t)
  for (const items of [{ chains: { root: 'request' } }, [1, 2, 3, 4]]) {
    const data = report()
    data.audits[id].details = { items }
    write('page.report', data)
    run('prepare')
    assert.deepEqual(JSON.parse(read('context').failures[0].details), Array.isArray(items) ? [1, 2, 3] : items)
  }
})

test('closed exact or semantic matches on later pages update only the bot journal', t => {
  const { run, write, writes, read } = fixture(t)
  const match = { number: 5, title: 'Описание', state: 'closed' }
  write('comments', [[{ id: 90, user: { login: 'someone' }, body: '<!-- lighthouse:journal -->' }],
    [{ id: 91, user: { login: 'github-actions[bot]' }, body: '<!-- lighthouse:journal -->\n- history' }]])
  write('issues', [[journal], [{ ...match, body: '<!-- lighthouse:example.org/:meta-description -->' }]])
  run('publish')
  write('issues', [[journal, { ...match, number: 7, pull_request: {} }], [match]])
  run('prepare')
  assert.deepEqual(read('context').issues, [match])
  write('result', { ...answer, duplicate: 5 })
  run('publish')
  assert.equal(writes().length, 2)
  for (const log of writes()) {
    assert.equal(log.method, 'PATCH')
    assert.equal(log.path, 'repos/owner/calendar/issues/comments/91')
    assert.match(log.body, /дубль не создан.*issues\/5/)
    assert.match(log.body, /history/)
  }
})

test('replay does not file a second issue if the model chooses another failed audit', t => {
  const { run, write, writes, env, read } = fixture(t)
  const data = report()
  data.audits.other.score = 0.5
  write('page.report', data)
  run('publish')
  write('issues', [[journal, { ...writes()[0], number: 31 }]])
  env.MODE = 'replay'
  run('prepare')
  assert.deepEqual(read('context').failures.map(a => a.id), [id])
  write('result', { ...answer, id: 'other' })
  run('publish', false)
  write('result', answer)
  run('publish')
  assert.equal(writes().length, 3)
  assert.match(writes()[2].body, /replay.*runs\/123.*дубль не создан.*issues\/31/)
})

test('demo and its replay stay separate from a real finding with the same id', t => {
  const { run, write, read, writes, env } = fixture(t)
  env.MODE = 'demo'
  run('demo')
  run('Check both reports')
  write('issues', [[journal, { number: 8, title: 'SEO', body: '<!-- lighthouse:example.org/:meta-description -->' }]])
  run('prepare')
  assert.deepEqual(read('context').issues, [])
  run('publish')
  const issue = writes()[0]
  assert.match(issue.title, /^\[Учебный аудит\]/)
  assert.match(issue.body, /Дефект приложения не подтверждён/)
  env.MODE = 'replay'
  write('issues', [[journal, { ...issue, number: 31 }]])
  run('publish')
  assert.match(writes()[2].body, /Учебный отчёт.*дубль не создан/)
})

test('no failures produces an explicit journal result', t => {
  const { run, write, writes } = fixture(t)
  write('page.report', report(1))
  write('result', { id: null })
  run('publish')
  assert.equal(writes().length, 1)
  assert.match(writes()[0].body, /Проваленных проверок нет/)
})

test('rejects unrelated, failed, or non-main replay runs and invalid IDs', t => {
  const { run, env, write } = fixture(t)
  const source = { path: '.github/workflows/audit.yml', conclusion: 'success', event: 'workflow_dispatch',
    head_branch: 'main', head_repository: { full_name: env.GITHUB_REPOSITORY } }
  write('source', source)
  run('Verify replay source')
  for (const patch of [{ path: 'other' }, { conclusion: 'failure' }, { head_branch: 'dev' }, { event: 'pull_request' }]) {
    write('source', { ...source, ...patch })
    run('Verify replay source', false)
  }
  env.SOURCE_RUN = '123/../456'
  run('Verify replay source', false)
})

test('health, Lighthouse, missing artifacts, malformed reports, model and GitHub errors stop publication', t => {
  const { run, stub, write, writes } = fixture(t)
  stub('timeout', 'exit 124')
  stub('npx', 'exit 0')
  run('Collect Lighthouse reports', false)
  stub('timeout', 'exit 0')
  stub('npx', 'exit 2')
  run('Collect Lighthouse reports', false)
  run('Check both reports', false)
  for (const bad of [{}, { ...report(), runtimeError: { code: 'FAILED' } }, { ...report(), requestedUrl: 'https://wrong.example/' }]) {
    write('page.report', bad)
    run('prepare', false)
  }
  write('page.report', report())
  for (const bad of [{ id: null }, { ...answer, id: 'other' }, { ...answer, duplicate: 888 }]) {
    write('result', bad)
    run('publish', false)
  }
  run('prepare')
  const invalid = { ...answer, id: 'ID проверки' }
  stub('opencode', `cat >/dev/null; echo '${JSON.stringify({ type: 'text', part: { text: JSON.stringify(invalid) } })}'`)
  run('Analyze Lighthouse report', false)
  stub('opencode', 'cat >/dev/null; echo \'{"type":"error"}\'')
  run('Analyze Lighthouse report', false)
  write('result', answer)
  stub('gh', 'exit 1')
  run('prepare', false)
  run('publish', false)
  assert.deepEqual(writes(), [])
})

test('replay remembers the original semantic match even without a marker in the issue', t => {
  const { run, write, writes, env, read } = fixture(t)
  const data = report()
  data.audits.other.score = 0.4
  write('page.report', data)
  write('issues', [[journal, { number: 77, title: 'Описание для поисковиков', body: 'Нужно заполнить description' }]])
  write('result', { ...answer, duplicate: 77 })
  run('publish')
  assert.equal(writes().length, 1)
  assert.match(writes()[0].body, /issues\/77/)
  env.MODE = 'replay'
  env.SOURCE_RUN = env.GITHUB_RUN_ID
  env.GITHUB_RUN_ID = '789'
  run('publish', false)
  write('comments', [[{ id: 91, user: { login: 'github-actions[bot]' }, body: writes()[0].body }]])
  run('prepare')
  assert.deepEqual(read('context').failures.map(a => a.id), [id])
  write('result', { ...answer, id: 'other' })
  run('publish', false)
  write('result', answer)
  run('publish')
  assert.equal(writes().length, 2)
  assert.equal(writes()[1].method, 'PATCH')
  assert.match(writes()[1].body, /replay.*дубль не создан.*issues\/77/)
})
