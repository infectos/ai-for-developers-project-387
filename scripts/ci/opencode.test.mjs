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

function publish(t, links, request = '/oc implement-spec #6', risk = 'Малый') {
  const { dir, run } = runner(t)
  writeFileSync(`${dir}/event`, JSON.stringify({ comment: { body: request } }))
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
  writeFileSync(`${dir}/gh`, '#!/bin/bash\ntouch "$RUNNER_TEMP/created"\n', { mode: 0o755 })
  const result = run('Push commits and open or update the PR', { ITEM: 'issue', BRANCH: 'work' })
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

for (const example of ['<!--\nCloses #7\n-->', '```text\nCloses #7\n```', '~~~\nCloses #7\n~~~', '    Closes #7', 'Closes #0']) {
  test(`ignore invalid closing reference ${JSON.stringify(example)}`, t => {
    const result = publish(t, example)
    assert.equal(result.pushed, false)
    assert.match(result.stderr, /Closes/)
  })
}

test('a section containing only a template comment is empty', t => {
  const result = publish(t, 'Closes #7', undefined, '<!-- Оценить -->')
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
