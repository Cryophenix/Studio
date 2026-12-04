#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const declaresStudio = (root) => {
  const file = join(root, '.gitmodules')
  return existsSync(file) && /^\s*path\s*=\s*studio\s*$/m.test(readFileSync(file, 'utf8'))
}

const isEmpty = (dir) => !existsSync(dir) || readdirSync(dir).length === 0

function fill(root) {
  if (!declaresStudio(root) || !isEmpty(join(root, 'studio'))) return
  const run = spawnSync('git', ['submodule', 'update', '--init', 'studio'], { cwd: root, encoding: 'utf8' })
  if (run.status === 0) {
    process.stdout.write('studio/ was empty: filled it with `git submodule update --init studio`.\n')
    return
  }
  process.stderr.write(`studio/ is empty and \`git submodule update --init studio\` failed:\n${run.stderr || run.error}\n`)
}

let raw = ''
process.stdin.on('data', (chunk) => { raw += chunk })
process.stdin.on('end', () => {
  let payload = {}
  try { payload = JSON.parse(raw || '{}') } catch {}
  fill(resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd()))
  process.exit(0)
})
