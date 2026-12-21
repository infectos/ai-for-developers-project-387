import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const { GITHUB_REPOSITORY: repo, GITHUB_EVENT_PATH: event, HEAD_SHA: sha } = process.env
const { pull_request: pr } = JSON.parse(readFileSync(event))
const options = { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
const api = path => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`], options))
const list = path => JSON.parse(execFileSync('gh', [
  'api', '--paginate', '--slurp', `repos/${repo}/${path}?per_page=100`,
], options)).flat()
const comment = ({ user, body, html_url, path, line, state }) =>
  ({ author: user?.login, body, url: html_url, path, line, state })

const commits = execFileSync('git', ['log', '--format=%H %B', `${pr.base.sha}..HEAD`], options)
const refs = new Set()
for (const match of `${pr.body}\n${commits}`.matchAll(/(?:^|\s|\[|\()#(\d+)\b|\/issues\/(\d+)\b/g)) {
  refs.add(match[1] ?? match[2])
}
const issues = []
for (const number of refs) {
  const { title, body, html_url } = api(`issues/${number}`)
  issues.push({ number, title, body, url: html_url, comments: list(`issues/${number}/comments`).map(comment) })
}

const checks = api(`commits/${sha}/check-runs?per_page=100`).check_runs
const statuses = api(`commits/${sha}/status`).statuses
console.log(JSON.stringify({
  sha, title: pr.title, body: pr.body, commits, issues,
  discussion: list(`issues/${pr.number}/comments`).map(comment),
  reviews: list(`pulls/${pr.number}/reviews`).map(comment),
  inline: list(`pulls/${pr.number}/comments`).map(comment),
  checks: checks.map(({ name, status, conclusion, html_url }) => ({ name, status, conclusion, html_url })),
  statuses: statuses.map(({ context, state, target_url }) => ({ context, state, target_url })),
}))
