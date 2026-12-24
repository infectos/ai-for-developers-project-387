import { readFileSync } from 'node:fs'

const { GITHUB_EVENT_PATH, RUNNER_TEMP } = process.env
const { comment } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'))
const command = /^\/(?:oc|opencode)\s+/
const confirmation = /^(?:да|продолжи|продолжай|продолжаем)[.!]?$/i

function request() {
  const current = comment.body.replace(command, '').trim()
  if (!confirmation.test(current)) return current

  // Follow short confirmations back to the last explicit owner command.
  const { comments } = JSON.parse(readFileSync(`${RUNNER_TEMP}/discussion.json`, 'utf8'))
  for (const { author, body, url } of comments.reverse()) {
    const id = Number(url.match(/#issuecomment-(\d+)$/)?.[1])
    if (!id || id >= comment.id || author !== comment.user.login || !command.test(body)) continue
    const previous = body.replace(command, '').trim()
    if (!confirmation.test(previous)) return previous
  }
  return ''
}

console.log(/\bimplement-spec\b/i.test(request()) ? '60m' : '15m')
