#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

const STUDIO_MARKERS = [join('claude', 'rules.md'), join('claude', 'hooks', 'studio-read-only.mjs')]

const isStudioCheckout = (dir) => STUDIO_MARKERS.every((marker) => existsSync(join(dir, marker)))

const isGitRoot = (dir) => existsSync(join(dir, '.git'))

const isInside = (file, dir) => file === dir || file.startsWith(dir.endsWith(sep) ? dir : dir + sep)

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
  return (
    `${file} is Studio code. Studio code is edited only in a Studio session: start Claude inside ${studio}. ` +
    `From this project, write the change you need on a card or in your report instead.`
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
