import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { step } from './workflow-step.mjs'

function runner(t) {
  const dir = mkdtempSync(`${tmpdir()}/opencode-`)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return {
    dir,
    run(name, env) {
      return spawnSync('bash', ['-eo', 'pipefail', '-c', step('opencode', name)], {
        encoding: 'utf8',
        env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_EVENT_PATH: `${dir}/event`,
          GITHUB_OUTPUT: `${dir}/output`, ...env },
      })
    },
  }
}

// Record the actual timeout passed by the workflow without contacting the model.
function runUntilTimeout(t, body, { item = 'issue', comments = [] } = {}) {
  const { dir, run } = runner(t)
  const comment = { id: 200, user: { login: 'infectos' }, body }
  writeFileSync(`${dir}/event`, JSON.stringify({ comment }))
  writeFileSync(`${dir}/discussion.json`, JSON.stringify({ comments }))
  writeFileSync(`${dir}/request`, 'Test request')
  writeFileSync(`${dir}/timeout`, '#!/bin/bash\necho "$3" > "$RUNNER_TEMP/limit"\nexit 124\n', { mode: 0o755 })
  const result = run('Run OpenCode', { ITEM: item })
  assert.equal(result.status, 124, result.stderr)
  assert.match(readFileSync(`${dir}/output`, 'utf8'), /reason=timeout\n$/)
  return readFileSync(`${dir}/limit`, 'utf8').trim()
}

test('issue #4 allows an hour for implement-spec and still reports a timeout', t => {
  const body = '/oc Запусти скилл implement-spec для согласованной\nспецификации #6 и связанных тикетов #7 и #8.'
  assert.equal(runUntilTimeout(t, body), '60m')
})

const earlier = { author: 'infectos', body: '/opencode /implement-spec #6', url: 'https://github.com/org/project/issues/4#issuecomment-100' }

test('a confirmation continuing implement-spec gets an hour', t => {
  const comments = [earlier, { author: 'github-actions', body: 'Продолжать?', url: '#issuecomment-110' }]
  assert.equal(runUntilTimeout(t, '/oc да', { comments }), '60m')
})

test('ordinary issue commands retain 15 minutes even after implementation', t => {
  assert.equal(runUntilTimeout(t, '/oc проверь документацию', { comments: [earlier] }), '15m')
})

test('other authors, plain text and later comments cannot extend the timeout', t => {
  const comments = [
    { ...earlier, author: 'other' },
    { ...earlier, body: 'Позже запущу implement-spec' },
    { ...earlier, url: '#issuecomment-301' },
  ]
  assert.equal(runUntilTimeout(t, '/oc да', { comments }), '15m')
})

test('PR commands retain 15 minutes even when they mention implement-spec', t => {
  assert.equal(runUntilTimeout(t, '/oc проверь implement-spec', { item: 'pr' }), '15m')
})

function publish(t, links, request = '/oc implement-spec #6', { risk = 'Малый', history = [[]] } = {}) {
  const { dir, run } = runner(t)
  const comment = { id: 200, user: { login: 'infectos' }, body: request }
  writeFileSync(`${dir}/event`, JSON.stringify({ comment }))
  if (history) writeFileSync(`${dir}/comments`, JSON.stringify(history))
  mkdirSync(`${dir}/result`)
  writeFileSync(`${dir}/result/reply.md`, `## Связанные задачи
Refs #4
${links}
## Согласование
Владелец
## Проверки
Тесты прошли
## Риск
${risk}
## Откат
git revert
`)
  writeFileSync(`${dir}/git`, '#!/bin/bash\nif [[ $1 == push ]]; then touch "$RUNNER_TEMP/pushed"; fi\n', { mode: 0o755 })
  writeFileSync(`${dir}/gh`, `#!/bin/bash
case "$*" in
  "api "*--paginate*--slurp*repos/org/project/issues/4/comments*)
    [[ $GH_TOKEN == issues ]] || exit 1
    cat "$RUNNER_TEMP/comments" ;;
  "pr create "*) touch "$RUNNER_TEMP/created" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })
  const result = run('Push commits and open or update the PR', {
    ITEM: 'issue', BRANCH: 'work', GITHUB_REPOSITORY: 'org/project', NUMBER: '4', ISSUES_TOKEN: 'issues',
  })
  return { ...result, pushed: existsSync(`${dir}/pushed`), created: existsSync(`${dir}/created`) }
}

test('implementation without Closes stops before push and PR creation', t => {
  const result = publish(t, '')
  assert.equal(result.pushed, false)
  assert.equal(result.created, false)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Closes/)
})

test('implementation may close several tasks', t => {
  const result = publish(t, 'Closes #7\nCloses #8')
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.pushed && result.created)
})

for (const links of [
  'Closes #7 <!-- подтверждено -->',
  '<!-- задача --> Closes #7',
  '<!-- начало --> Closes #7 <!-- конец -->',
  '<!-- первая строка\nвторая строка --> Closes #7',
  'Closes #7 <!-- первая строка\nвторая строка -->',
]) {
  test(`keep a closing reference outside comments: ${JSON.stringify(links)}`, t => {
    const result = publish(t, links)
    assert.equal(result.status, 0, result.stderr)
    assert.ok(result.pushed && result.created)
  })
}

test('keep section text beside a template comment', t => {
  const result = publish(t, 'Closes #7', undefined, { risk: 'Малый <!-- подробнее в CI -->' })
  assert.equal(result.status, 0, result.stderr)
})

for (const example of [
  '<!-- Closes #7 -->',
  'Описание <!-- Closes #7 -->',
  '<!--\nCloses #7\n-->',
  'Closes <!-- первая строка\nвторая строка --> #7',
  'Clo<!-- скрытый текст -->ses #7',
  '```text\nCloses #7\n```',
  '~~~\nCloses #7\n~~~',
  '    Closes #7',
  'Closes #0',
]) {
  test(`ignore invalid closing reference ${JSON.stringify(example)}`, t => {
    const result = publish(t, example)
    assert.equal(result.pushed, false)
    assert.match(result.stderr, /Closes/)
  })
}

test('a section containing only a template comment is empty', t => {
  const result = publish(t, 'Closes #7', undefined, { risk: '<!-- Оценить -->' })
  assert.equal(result.pushed, false)
  assert.match(result.stderr, /Риск/)
})

const reason = 'Задачи не закрываются — уточнение словаря перед реализацией.'

test('preparatory PR can explain why the issue remains open', t => {
  const result = publish(t, reason, '/oc уточни словарь')
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.pushed && result.created)
})

test('preparatory PR must give a reason', t => {
  assert.equal(publish(t, 'Задачи не закрываются — ', '/oc уточни словарь').pushed, false)
})

test('implement-spec cannot opt out of closing issues', t => {
  const result = publish(t, reason, '/oc запусти скилл implement-spec для #6')
  assert.equal(result.pushed, false)
  assert.match(result.stderr, /Closes/)
})

test('a short reply after implement-spec still requires Closes before push', t => {
  const history = [[
    { id: 10, user: { login: 'infectos' }, body: '/oc запусти implement-spec для #6' },
    { id: 11, user: { login: 'github-actions[bot]' }, body: 'Продолжать?' },
  ]]
  const result = publish(t, reason, '/oc да', { history })
  assert.equal(result.pushed, false)
  assert.equal(result.created, false)
  assert.match(result.stderr, /Closes/)
})

test('a previous /opencode on another page requires Closes and accepts a valid reply', t => {
  const history = [[{ id: 1, user: { login: 'infectos' }, body: '/oc triage' }], [
    { id: 110, user: { login: 'infectos' }, body: '/opencode /implement-spec #6' },
  ]]
  assert.match(publish(t, reason, '/oc да', { history }).stderr, /Closes/)
  const result = publish(t, 'Closes #7', '/oc да', { history })
  assert.ok(result.pushed && result.created)
})

test('only earlier commands from the owner affect a preparatory PR', t => {
  const history = [[
    { id: 1, user: { login: 'someone' }, body: '/oc implement-spec' },
    { id: 2, user: { login: 'github-actions[bot]' }, body: '/oc implement-spec' },
    { id: 3, user: { login: 'infectos' }, body: 'Позже запущу /oc implement-spec' },
    { id: 201, user: { login: 'infectos' }, body: '/oc implement-spec' },
  ]]
  assert.ok(publish(t, reason, '/oc да', { history }).created)
})

test('a failed history request cannot grant the preparatory exception', t => {
  const result = publish(t, reason, '/oc да', { history: null })
  assert.notEqual(result.status, 0)
  assert.ok(!result.pushed && !result.created)
})

for (const [item, budget, key, expected] of [
  ['pr', 'true', 'false', 'reason=infra'],
  ['issue', '', 'false', 'reason=infra'],
  ['pr', 'false', 'false', 'reason=limit_exhausted'],
  ['pr', 'false', 'true', 'reason=limit_exhausted'],
  ['pr', 'true', 'true', 'allowed=true'],
  ['issue', '', 'true', 'allowed=true'],
]) {
  test(`${item} with budget=${budget}, key=${key} returns ${expected}`, t => {
    const { dir, run } = runner(t)
    const result = run('Check model access', { ITEM: item, BUDGET: budget, HAS_KEY: key })
    assert.equal(result.status, expected === 'reason=infra' ? 1 : 0, result.stderr)
    assert.equal(readFileSync(`${dir}/output`, 'utf8').trim(), expected)
  })
}
