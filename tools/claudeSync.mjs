#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { PROJECT, STUDIO } from '../config.mjs'
import { flag, readCommand } from './cli.mjs'

const claudeDir = join(STUDIO, 'claude')

const CLAUDE_SYNC = {
  name: 'claude sync',
  usage: "usage: studio claude sync [--check]\n  copies the Studio's claude/agents, claude/skills and the fill-studio hook into the project's .claude/",
  flags: [flag('--check', 'writes nothing, lists the copies that differ from the Studio; exit 1 on one')],
  failCode: 2,
}

function filesUnder(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

function copies(project) {
  const target = join(project, '.claude')
  const pairs = ['agents', 'skills'].flatMap((part) =>
    filesUnder(join(claudeDir, part)).map((from) => [from, join(target, part, relative(join(claudeDir, part), from))]),
  )
  pairs.push([join(claudeDir, 'hooks', 'fill-studio.mjs'), join(target, 'hooks', 'fill-studio.mjs')])
  return pairs
}

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n')

function main() {
  const args = readCommand(CLAUDE_SYNC)
  const project = PROJECT.root
  if (project === STUDIO) throw new Error('the Studio itself is not a project: run it from a project that holds the Studio')
  const differing = []
  for (const [from, to] of copies(project)) {
    const source = readFileSync(from, 'utf8')
    if (existsSync(to) && sameText(source, readFileSync(to, 'utf8'))) continue
    const shown = relative(project, to).split('\\').join('/')
    differing.push(shown)
    if (args.check) continue
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, source)
    console.log(`wrote ${shown}`)
  }
  if (!args.check) {
    if (!differing.length) console.log('claude sync: already up to date')
    return 0
  }
  if (!differing.length) {
    console.log('claude sync: up to date')
    return 0
  }
  for (const shown of differing) console.log(`differs from the Studio: ${shown}`)
  console.log('run `node studio/bin/studio.mjs claude sync` and commit the copies')
  return 1
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(`claude sync: ${error.message}`)
  process.exitCode = 2
}
