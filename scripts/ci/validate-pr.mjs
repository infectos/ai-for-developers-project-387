import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const required = ['Связанные задачи', 'Согласование', 'Проверки', 'Риск', 'Откат']

// Only prose in the template counts, never fenced examples or HTML comments.
function* prose(body) {
  let fence
  let comment = false
  for (let line of body.split(/\r?\n/)) {
    if (fence) {
      if (fence.test(line)) fence = undefined
      continue
    }
    if (comment) {
      const end = line.indexOf('-->')
      if (end === -1) continue
      line = line.slice(end + 3)
      comment = false
    }
    if (/^( {4}| *\t)/.test(line)) continue
    line = line.replace(/<!--.*?(-->|$)/g, (_, end) => {
      comment = !end
      return ' '
    })
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (marker) {
      fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`)
      continue
    }
    yield line
  }
}

function implementsSpec(current) {
  const mentionsSkill = body => /\bimplement-spec\b/i.test(body)
  if (mentionsSkill(current.body)) return true

  // The workflow already authenticated the command author. Ignore later commands on reruns.
  const { GITHUB_REPOSITORY, NUMBER } = process.env
  const history = execFileSync('gh', [
    'api', '--paginate', '--slurp', `repos/${GITHUB_REPOSITORY}/issues/${NUMBER}/comments?per_page=100`,
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  return JSON.parse(history).flat().some(({ id, user, body }) =>
    id < current.id && user?.login === current.user.login &&
    /^\/(oc|opencode)(\s|$)/.test(body) && mentionsSkill(body))
}

function validate(body, current) {
  const sections = new Map()
  let lines
  for (const line of prose(body)) {
    if (line.startsWith('## ')) {
      lines = []
      sections.set(line.slice(3).trim(), lines)
    } else if (line.trim()) {
      lines?.push(line.trim())
    }
  }
  for (const heading of required) {
    if (!sections.get(heading)?.length) throw new Error(`Не заполнен раздел «${heading}»`)
  }
  const links = sections.get('Связанные задачи')
  const closes = links.some(line => /^Closes #[1-9]\d*$/.test(line))
  const preparatory = links.some(line => /^Задачи не закрываются — \S/.test(line))
  if (preparatory && (closes || implementsSpec(current))) {
    throw new Error('Для реализации укажите Closes #N без отказа от закрытия задач')
  }
  if (!closes && !preparatory) {
    throw new Error('В разделе «Связанные задачи» нужна отдельная строка Closes #N')
  }
}

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
try {
  validate(readFileSync(process.argv[2], 'utf8'), event.comment)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
