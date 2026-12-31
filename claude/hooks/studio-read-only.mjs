#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

const STUDIO_MARKERS = [join('claude', 'rules.md'), join('claude', 'hooks', 'studio-read-only.mjs')]
const SHARED = 'main'

const isStudioCheckout = (dir) => STUDIO_MARKERS.every((marker) => existsSync(join(dir, marker)))

const isGitRoot = (dir) => existsSync(join(dir, '.git'))

const isInside = (file, dir) => file === dir || file.startsWith(dir.endsWith(sep) ? dir : dir + sep)

const branchOf = (dir) => spawnSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout?.trim() ?? ''

function studioFolderHolding(file) {
  let child = file
  let dir = dirname(file)
  while (dir !== child) {
    if (child === join(dir, 'studio') && isGitRoot(dir)) return child
    child = dir
    dir = dirname(dir)
  }
  return null
}

function decide(payload) {
  const target = payload.tool_input?.file_path || payload.tool_input?.notebook_path
  if (!target) return null
  const sessionRoot = resolve(process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd())
  const file = resolve(payload.cwd || sessionRoot, target)
  if (isStudioCheckout(sessionRoot) && isInside(file, sessionRoot)) return null
  const studio = studioFolderHolding(file)
  if (!studio) return null
  const branch = branchOf(studio)
  if (branch && branch !== SHARED) return null
  return (
    `${file} is Studio code, and ${studio} stands on ${branch || 'no branch'}. ` +
    `Make a branch named after the fix there first (git switch -c <fix>), then push it with the work.`
  )
}

let raw = ''
process.stdin.on('data', (chunk) => { raw += chunk })
process.stdin.on('end', () => {
  let payload
  try { payload = JSON.parse(raw || '{}') } catch { process.exit(0) }
  const reason = decide(payload)
  if (!reason) process.exit(0)
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }))
  process.exit(0)
})
