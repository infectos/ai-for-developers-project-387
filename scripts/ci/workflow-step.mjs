import { readFileSync } from 'node:fs'

// Run the actual Bash from a named Actions step without GitHub credentials.
export function step(workflow, name) {
  const yaml = readFileSync(new URL(`../../.github/workflows/${workflow}.yml`, import.meta.url), 'utf8')
  const block = yaml.split(/^      - /m).find(text => text.startsWith(`name: ${name}\n`))
  const script = block?.match(/^        run: \|\n((?:          .*\n|\n)+)/m)
  if (!script) throw new Error(`Missing run block: ${name}`)
  return script[1].replace(/^          /gm, '')
}
