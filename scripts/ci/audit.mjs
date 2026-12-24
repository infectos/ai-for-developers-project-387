import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const {
  RUNNER_TEMP, APP_URL, MODE, SOURCE_RUN, ARTIFACT_URL, AUDIT_ISSUE_NUMBER: journal,
  GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run, GITHUB_SERVER_URL: server,
} = process.env
const dir = `${RUNNER_TEMP}/lighthouse`
const page = new URL(APP_URL)
const prefix = '[Учебный аудит]'
const warning = 'Учебный отчёт. Дефект приложения не подтверждён.'
const summary = '<!-- lighthouse:journal -->'
const reportPath = `${dir}/page.report.json`

function verifySource() {
  const source = JSON.parse(readFileSync(0))
  if (source.path !== '.github/workflows/audit.yml' || source.head_branch !== 'main' ||
      source.head_repository?.full_name !== repo || source.conclusion !== 'success' ||
      !['schedule', 'workflow_dispatch'].includes(source.event)) {
    throw new Error('Expected a successful audit from main')
  }
}

function saveResult() {
  let reply
  for (const line of readFileSync(0, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const event = JSON.parse(line)
    if (event.type === 'error') throw new Error('OpenCode failed')
    if (event.type === 'text' && event.part.text.trim()) reply = event.part.text.trim()
  }
  if (!reply) throw new Error('Empty OpenCode response')
  const result = JSON.parse(reply.replace(/^```(?:json)?|```$/g, ''))
  const { failures } = JSON.parse(readFileSync(`${dir}/context.json`))
  if (failures.length ? !failures.some(a => a.id === result.id) : result.id !== null) {
    throw new Error('OpenCode returned an unknown audit ID')
  }
  writeFileSync(`${dir}/result.json`, JSON.stringify(result))
}

function demo() {
  const title = 'Отсутствует метаописание страницы'
  const id = 'meta-description'
  writeFileSync(reportPath, JSON.stringify({
    demo: true, requestedUrl: APP_URL,
    categories: { seo: { score: 0, auditRefs: [{ id, weight: 1 }] } },
    audits: { [id]: { id, title, score: 0, scoreDisplayMode: 'binary' } },
  }))
  writeFileSync(`${dir}/page.report.html`, `<!doctype html><html lang="ru"><meta charset="utf-8">
    <title>Учебный аудит Lighthouse</title><h1>${warning}</h1>
    <p>Календарь звонков — ${APP_URL}</p><p>SEO · ${id} · 0/100 · ${title}</p></html>`)
}

function api(path, method, body) {
  const args = method ? ['--method', method, '--input', '-'] : ['--paginate', '--slurp']
  try {
    return JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`, ...args], {
      encoding: 'utf8', input: JSON.stringify(body), maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    }))
  } catch {
    throw new Error(`GitHub API failed: ${method ?? 'GET'} ${path}`)
  }
}

function readReport() {
  const raw = readFileSync(reportPath)
  const { requestedUrl, runtimeError, categories, audits, demo = false } = JSON.parse(raw)
  if (requestedUrl !== APP_URL || runtimeError || typeof demo !== 'boolean' ||
      (MODE !== 'replay' && demo !== (MODE === 'demo'))) throw new Error('Unexpected report')
  const failures = []
  const scores = {}
  for (const category of demo ? ['seo'] : ['performance', 'accessibility', 'best-practices', 'seo']) {
    const { score, auditRefs } = categories[category]
    if (!Number.isFinite(score) || score < 0 || score > 1 || !auditRefs.length) throw new Error('Incomplete report')
    scores[category] = Math.round(score * 100)
    for (const { id, weight } of auditRefs) {
      const audit = audits[id]
      if (!audit || audit.id !== id || !/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid audit')
      if (audit.scoreDisplayMode === 'error') throw new Error(`Lighthouse error: ${id}`)
      if (audit.score === null || audit.score === 1 || failures.some(item => item.id === id)) continue
      if (!Number.isFinite(audit.score) || audit.score < 0 || audit.score > 1) throw new Error('Invalid score')
      const items = audit.details?.items
      failures.push({
        id, category, weight, score: audit.score, title: audit.title, displayValue: audit.displayValue,
        description: audit.description,
        details: JSON.stringify(Array.isArray(items) ? items.slice(0, 3) : items)?.slice(0, 1500),
      })
    }
  }
  const hash = createHash('sha256').update(raw).digest('hex')
  return { demo, scores, failures, fingerprint: `<!-- report:${hash} -->` }
}

function marker(demo, id) {
  return `<!-- lighthouse${demo ? '-demo' : ''}:${page.host}${page.pathname}:${id} -->`
}

function issues(demo) {
  const items = api('issues?state=all&per_page=100').flat().filter(item => !item.pull_request)
  if (!items.some(item => item.number === Number(journal))) throw new Error('Missing audit journal')
  return items.filter(item => item.number !== Number(journal) &&
    (item.title.startsWith(prefix) || !!item.body?.includes('<!-- lighthouse-demo:')) === demo)
}

function journalComment() {
  const comments = api(`issues/${journal}/comments?per_page=100`).flat()
  return comments.find(c => c.user.login === 'github-actions[bot]' && c.body.startsWith(summary))
}

// При смысловом совпадении исходная задача не содержит ни маркера, ни хеша отчёта.
function replay({ demo, failures, fingerprint }, items, comment) {
  if (MODE !== 'replay' || !failures.length) return
  const entry = comment?.body.split('\n').find(line => line.startsWith(`- [Запуск ${SOURCE_RUN}]`))
  const match = entry?.match(/<!-- audit:([a-z0-9-]+):(\d+) -->$/)
  const issue = match ? items.find(item => item.number === Number(match[2])) :
    items.find(item => item.body?.includes(fingerprint))
  const audit = failures.find(a => match ? a.id === match[1] : issue?.body.includes(marker(demo, a.id)))
  if (!issue || !audit) throw new Error('Missing original finding for replay')
  return { issue, audit }
}

function prepare() {
  const report = readReport()
  const { demo, scores, failures } = report
  const items = issues(demo)
  const selected = MODE === 'replay' && replay(report, items, journalComment())?.audit
  const candidates = items.map(({ number, title, state, body }) =>
    ({ number, title, state, body: body?.slice(0, 1200) }))
  writeFileSync(`${dir}/context.json`, JSON.stringify({
    page: APP_URL, demo, scores, failures: selected ? [selected] : failures, issues: candidates,
  }))
}

function prose(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1500) throw new Error('Invalid text')
  return text.replace(/\s+/g, ' ').replace(/[<>`@#\[\]]/g, '').trim()
}

function publish() {
  const report = readReport()
  const { demo, scores, failures, fingerprint } = report
  const { id, duplicate, problem, fix } = JSON.parse(readFileSync(`${dir}/result.json`))
  const items = issues(demo)
  const previous = journalComment()
  const original = replay(report, items, previous)
  const runLink = `[Запуск ${run}](${server}/${repo}/actions/runs/${run})`
  const artifact = `[Отчёт Lighthouse](${ARTIFACT_URL})`
  const mode = MODE === 'replay' ? `replay [из ${SOURCE_RUN}](${server}/${repo}/actions/runs/${SOURCE_RUN})` : MODE
  const results = Object.entries(scores).map(([name, value]) => `${name} ${value}`).join(', ')
  let outcome = 'Проваленных проверок нет.'
  if (failures.length || id !== null) {
    const audit = failures.find(a => a.id === id)
    if (!audit) throw new Error('Expected a failed audit')
    const key = marker(demo, id)
    if (original && original.audit.id !== id) throw new Error('Replay finding changed')
    const existing = original?.issue ?? items.find(item => item.body?.includes(key)) ??
      items.find(item => item.number === duplicate)
    if (!existing && duplicate !== null) throw new Error('Unknown duplicate')
    const metrics = `${id} — score ${audit.score}${audit.displayValue ? ', ' + prose(audit.displayValue) : ''}`
    let issue = existing
    if (!issue) {
      const title = `${demo ? prefix + ' ' : ''}Lighthouse · ${id} · ${prose(problem)}`.slice(0, 200)
      const body = [
        key, fingerprint, demo && warning, `[Календарь звонков](${APP_URL}) — главная страница проекта 386`,
        prose(problem), `Lighthouse · ${audit.category} · ${metrics}`, results,
        `Предлагаемое исправление — ${prose(fix)}`, `${runLink} · ${artifact}`,
      ].filter(Boolean).join('\n\n')
      issue = api('issues', 'POST', { title, body, labels: ['needs-triage'] })
    }
    if (!Number.isInteger(issue.number)) throw new Error('Missing issue number')
    const status = existing ? 'Повтор, дубль не создан' : 'Создана задача'
    outcome = `${status} [#${issue.number}](${server}/${repo}/issues/${issue.number}). ${metrics}. ${prose(problem)}`
    outcome += ` <!-- audit:${id}:${issue.number} -->`
  }
  const entry = `- ${runLink} · ${artifact} · ${mode} · ${demo ? warning + ' ' : ''}${results}. ${outcome}`
  const history = previous?.body.split('\n').filter(line => line.startsWith('- ') && !line.includes(runLink)) ?? []
  const body = [summary, '### Последние аудиты Lighthouse', '', entry, ...history.slice(0, 19)].join('\n')
  if (previous) api(`issues/comments/${previous.id}`, 'PATCH', { body })
  else api(`issues/${journal}/comments`, 'POST', { body })
}

switch (process.argv[2]) {
  case 'source': verifySource(); break
  case 'check': readReport(); break
  case 'result': saveResult(); break
  case 'demo': demo(); break
  case 'prepare': prepare(); break
  case 'publish': publish(); break
  default: throw new Error('Unknown audit operation')
}
