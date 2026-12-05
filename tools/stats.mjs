#!/usr/bin/env node
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOUR = 3600e3
const MINUTE = 60e3
const KIND_WINDOW = 15 * MINUTE
const QUARTER = 15 * MINUTE
const TOKEN_KINDS = [
  ['input', 'input_tokens'],
  ['output', 'output_tokens'],
  ['cacheRead', 'cache_read_input_tokens'],
  ['cacheWrite', 'cache_creation_input_tokens'],
]
const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23' })
const dayFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' })

function noTokens() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
}

function addCounts(into, from) {
  for (const [key, value] of Object.entries(from)) into[key] = (into[key] || 0) + value
  return into
}

function usage() {
  return [
    'node tools/stats.mjs [options]',
    '  --root <dir>        transcript folder (repeatable); default: ~/.claude/projects, plus the Windows one under WSL',
    '  --since <date>      start day, YYYY-MM-DD',
    '  --days <n>          last n days (default 30)',
    '  --project <name>    only this project',
    '  --alias name=other  count project "name" as "other" (repeatable)',
    '  --idle <min>        a pause longer than this is not counted (default 15)',
    '  --kinds <file>      rules for kinds of work (default tools/stats.kinds.json)',
    '  --json              print JSON',
  ].join('\n')
}

function parseArgs(argv) {
  const args = { roots: [], since: null, days: 30, project: null, aliases: new Map(), idle: 15, kinds: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--root') args.roots.push(next())
    else if (a === '--since') args.since = next()
    else if (a === '--days') args.days = Number(next())
    else if (a === '--project') args.project = next().toLowerCase()
    else if (a === '--alias') {
      const [from, to] = next().split('=')
      if (!from || !to) throw new Error('--alias wants name=other')
      args.aliases.set(from.toLowerCase(), to)
    } else if (a === '--idle') args.idle = Number(next())
    else if (a === '--kinds') args.kinds = next()
    else if (a === '--json') args.json = true
    else if (a === '--help' || a === '-h') {
      console.log(usage())
      process.exit(0)
    } else throw new Error(`unknown argument: ${a}\n${usage()}`)
  }
  if (!Number.isFinite(args.days) || args.days <= 0) throw new Error('--days wants a positive number')
  if (!Number.isFinite(args.idle) || args.idle <= 0) throw new Error('--idle wants a positive number of minutes')
  return args
}

function isWsl() {
  if (process.env.WSL_DISTRO_NAME) return true
  try {
    return /microsoft/i.test(readFileSync('/proc/version', 'utf8'))
  } catch {
    return false
  }
}

function defaultRoots() {
  const roots = [join(homedir(), '.claude', 'projects')]
  if (isWsl() && existsSync('/mnt/c/Users')) {
    for (const user of readdirSync('/mnt/c/Users')) {
      const dir = join('/mnt/c/Users', user, '.claude', 'projects')
      try {
        if (statSync(dir).isDirectory()) roots.push(dir)
      } catch {}
    }
  }
  return roots.filter((dir) => existsSync(dir))
}

function startTime(args) {
  if (args.since) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(args.since)
    if (!m) throw new Error('--since wants YYYY-MM-DD')
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
  }
  return Date.now() - args.days * 24 * HOUR
}

function loadKinds(file) {
  const rules = JSON.parse(readFileSync(file, 'utf8')).kinds
  if (!Array.isArray(rules) || rules.length === 0) throw new Error(`${file}: no "kinds" list`)
  const compile = (list) => (list || []).map((p) => new RegExp(p, 'i'))
  return rules.map((r) => ({
    kind: r.kind,
    paths: compile(r.paths),
    tools: compile(r.tools),
    commands: compile(r.commands),
    words: compile(r.words),
    fallback: !r.paths && !r.tools && !r.commands && !r.words,
  }))
}

function listFiles(roots, since) {
  const recent = (file) => {
    try {
      return statSync(file).mtimeMs >= since
    } catch {
      return false
    }
  }
  const mains = []
  const subs = []
  for (const root of roots) {
    for (const folder of readdirSync(root, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue
      const dir = join(root, folder.name)
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isFile() && entry.name.endsWith('.jsonl')) {
          if (!recent(path)) continue
          if (entry.name.startsWith('agent-')) subs.push({ path, folder: folder.name, session: null })
          else mains.push({ path, folder: folder.name, session: entry.name.slice(0, -6) })
        } else if (entry.isDirectory()) {
          const subDir = join(path, 'subagents')
          if (!existsSync(subDir)) continue
          for (const sub of readdirSync(subDir, { recursive: true })) {
            const subPath = join(subDir, sub)
            if (/^agent-.*\.jsonl$/.test(basename(sub)) && recent(subPath)) {
              subs.push({ path: subPath, folder: folder.name, session: entry.name })
            }
          }
        }
      }
    }
  }
  return { mains, subs }
}

async function eachLine(path, onLine) {
  const stream = createReadStream(path, { highWaterMark: 4 << 20 })
  let rest = null
  for await (const chunk of stream) {
    let buf = rest ? Buffer.concat([rest, chunk]) : chunk
    let start = 0
    let nl
    while ((nl = buf.indexOf(10, start)) !== -1) {
      if (nl > start) onLine(buf.toString('utf8', start, nl))
      start = nl + 1
    }
    rest = start < buf.length ? buf.subarray(start) : null
  }
  if (rest && rest.length) onLine(rest.toString('utf8'))
}

function slash(p) {
  return p.replace(/\\/g, '/')
}

function projectRootOf(cwd) {
  const p = slash(cwd).replace(/\/+$/, '')
  const cut = p.search(/\/\.claude\/worktrees\//i)
  return cut === -1 ? p : p.slice(0, cut)
}

function folderFallbackName(folder) {
  const clean = folder.replace(/--claude-worktrees-.*$/, '')
  const parts = clean.split('-').filter(Boolean)
  return parts[parts.length - 1] || folder
}

function promptText(entry) {
  const content = entry.message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  if (content.some((c) => c.type === 'tool_result')) return null
  const texts = content.filter((c) => c.type === 'text').map((c) => c.text)
  return texts.length ? texts.join('\n') : null
}

function typedPrompt(entry) {
  if (entry.type !== 'user' || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return null
  if (entry.origin?.kind && entry.origin.kind !== 'human') return null
  if (entry.promptSource && entry.promptSource !== 'typed' && entry.promptSource !== 'queued') return null
  const text = promptText(entry)
  if (!text) return null
  const t = text.trimStart()
  if (t.startsWith('<') || t.startsWith('[Request interrupted') || t.startsWith('Caveat:')) return null
  if (t.startsWith('This session is being continued')) return null
  return text
}

function commandPaths(command) {
  return command
    .split(/[\s"'`;|&<>()=,]+/)
    .filter((tok) => /^[\w.~$:*{}@-]*([\\/][\w.*{}@$-]+)+[\\/]?$/.test(tok) && !tok.includes('//'))
}

class Signals {
  constructor() {
    this.paths = []
    this.tools = []
    this.commands = []
    this.words = []
  }
}

function samePathStyle(p) {
  return slash(p)
    .replace(/^\/mnt\/([a-z])\//i, '$1:/')
    .replace(/^\/([a-z])\//i, '$1:/')
}

function relativePath(raw, roots) {
  const p = samePathStyle(raw)
  const lower = p.toLowerCase()
  for (const root of roots) {
    if (lower.startsWith(root + '/')) return p.slice(root.length + 1)
  }
  const wt = p.search(/\/\.claude\/worktrees\/[^/]+\//i)
  if (wt !== -1) return p.slice(wt).replace(/^\/\.claude\/worktrees\/[^/]+\//i, '')
  if (/^([a-z]:)?\/|^~|^\$/i.test(p)) return p.slice(p.lastIndexOf('/') + 1)
  return p
}

function addToolSignals(signals, block, roots) {
  const input = block.input || {}
  signals.tools.push(block.name)
  for (const key of ['file_path', 'path', 'notebook_path', 'pattern', 'glob']) {
    if (typeof input[key] === 'string') signals.paths.push(relativePath(input[key], roots))
  }
  if (typeof input.command === 'string') {
    signals.commands.push(input.command)
    for (const tok of commandPaths(input.command)) signals.paths.push(relativePath(tok, roots))
  }
  const brief = block.name === 'Skill' ? input.skill : block.name === 'Agent' || block.name === 'Task' ? input.description : null
  if (typeof brief === 'string') signals.words.push(brief)
}

function classify(rules, signals, prompt) {
  const votes = new Map()
  const seen = new Set()
  const vote = (field, value, group = value) => {
    const rule = rules.find((r) => r[field].some((re) => re.test(value)))
    if (!rule || seen.has(`${rule.kind}\n${group}`)) return
    seen.add(`${rule.kind}\n${group}`)
    votes.set(rule, (votes.get(rule) || 0) + 1)
  }
  for (const p of signals.paths) vote('paths', p, p.slice(0, p.lastIndexOf('/') + 1) || p)
  for (const field of ['tools', 'commands']) for (const value of signals[field]) vote(field, value)
  for (const value of signals.words) vote('words', value)
  if (!votes.size && prompt) vote('words', prompt)
  let best = null
  for (const r of rules) if (votes.has(r) && (!best || votes.get(r) > votes.get(best))) best = r
  return (best || rules.find((r) => r.fallback))?.kind || 'Other'
}

function activeSegments(times, idle) {
  times.sort((a, b) => a - b)
  const segs = []
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1]
    if (gap > 0 && gap <= idle) segs.push([times[i - 1], times[i]])
  }
  return segs
}

function newProject(name) {
  return {
    name,
    segments: [],
    subHours: 0,
    subCount: 0,
    mainOut: 0,
    subOut: 0,
    prompts: 0,
    toolCalls: 0,
    hours: 0,
    activeHours: 0,
    sessions: 0,
    turns: 0,
    tokens: noTokens(),
    tokensByDay: {},
    tools: {},
    models: {},
    kinds: {},
  }
}

function unionInto(segments, onPiece) {
  segments.sort((a, b) => a[0] - b[0])
  let cursor = -Infinity
  for (const [a, b, kind] of segments) {
    const from = Math.max(a, cursor)
    if (b > from) onPiece(from, b, kind)
    cursor = Math.max(cursor, b)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const started = Date.now()
  const here = dirname(fileURLToPath(import.meta.url))
  const rules = loadKinds(args.kinds || join(here, 'stats.kinds.json'))
  const roots = args.roots.length ? args.roots : defaultRoots()
  if (!roots.length) throw new Error('no transcript folder found: pass --root <dir>')
  const since = startTime(args)
  const idle = args.idle * MINUTE
  const { mains, subs } = listFiles(roots, since)

  const projects = new Map()
  const sessionProject = new Map()
  const seenMessages = new Set()
  const seenTools = new Set()
  const seenPrompts = new Set()
  let badLines = 0

  const projectFor = (rawName) => {
    const key = rawName.toLowerCase()
    const aliased = args.aliases.get(key)
    const finalKey = aliased ? aliased.toLowerCase() : key
    if (!projects.has(finalKey)) projects.set(finalKey, newProject(aliased || rawName))
    return projects.get(finalKey)
  }

  const readEntries = async (path, onEntry) => {
    await eachLine(path, (line) => {
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        badLines++
        return
      }
      onEntry(entry)
    })
  }

  const countAssistant = (entry, project, isSub, signals, roots) => {
    const msg = entry.message
    if (!msg) return
    const id = msg.id ? `${msg.id}:${entry.requestId || ''}` : null
    if (id && !seenMessages.has(id)) {
      seenMessages.add(id)
      const usage = msg.usage || {}
      const out = usage.output_tokens || 0
      const model = msg.model
      if (model && model !== '<synthetic>') {
        project.turns++
        const counted = (project.models[model] ??= { messages: 0, outputTokens: 0 })
        counted.messages++
        counted.outputTokens += out
        if (isSub) project.subOut += out
        else project.mainOut += out
        const t = entry.timestamp ? Date.parse(entry.timestamp) : NaN
        const byDay = Number.isFinite(t) ? (project.tokensByDay[dayFmt.format(t)] ??= noTokens()) : null
        for (const [kind, key] of TOKEN_KINDS) {
          project.tokens[kind] += usage[key] || 0
          if (byDay) byDay[kind] += usage[key] || 0
        }
      }
    }
    if (!Array.isArray(msg.content)) return
    for (const block of msg.content) {
      if (block.type !== 'tool_use') continue
      if (block.id && seenTools.has(block.id)) continue
      if (block.id) seenTools.add(block.id)
      project.toolCalls++
      project.tools[block.name] = (project.tools[block.name] || 0) + 1
      if (signals) addToolSignals(signals, block, roots)
    }
  }

  const readMain = async (file) => {
    const times = []
    const events = []
    let cwd = null
    let project = null
    const pending = []
    await readEntries(file.path, (entry) => {
      if (!cwd && typeof entry.cwd === 'string') cwd = entry.cwd
      const t = entry.timestamp ? Date.parse(entry.timestamp) : NaN
      if (!(t >= since)) return
      if (entry.isSidechain) {
        pending.push({ entry, sub: true })
        return
      }
      times.push(t)
      if (entry.type === 'user') {
        const text = typedPrompt(entry)
        if (text) events.push({ t, prompt: text, uuid: entry.uuid })
      } else if (entry.type === 'assistant') {
        events.push({ t, entry })
      }
    })
    project = projectFor(cwd ? basename(projectRootOf(cwd)) || cwd : folderFallbackName(file.folder))
    sessionProject.set(file.session, project)
    const rootsForPaths = cwd
      ? [...new Set([samePathStyle(cwd).replace(/\/+$/, ''), samePathStyle(projectRootOf(cwd))].map((r) => r.toLowerCase()))]
      : []

    const blocks = new Map()
    events.sort((a, b) => a.t - b.t)
    let turnStart = events.length ? events[0].t : 0
    let turnPrompt = ''
    let turn = 0
    const blockOf = (t) => {
      const key = `${turn}:${Math.floor((t - turnStart) / KIND_WINDOW)}`
      if (!blocks.has(key)) blocks.set(key, { signals: new Signals(), prompt: turnPrompt })
      return key
    }
    const keyAt = []
    for (const ev of events) {
      if (ev.prompt !== undefined) {
        if (!ev.uuid || !seenPrompts.has(ev.uuid)) {
          if (ev.uuid) seenPrompts.add(ev.uuid)
          project.prompts++
        }
        turn++
        turnStart = ev.t
        turnPrompt = ev.prompt
      }
      const key = blockOf(ev.t)
      keyAt.push([ev.t, key])
      if (ev.entry) countAssistant(ev.entry, project, false, blocks.get(key).signals, rootsForPaths)
    }
    for (const { entry } of pending) {
      if (entry.type === 'assistant') countAssistant(entry, project, true, null, rootsForPaths)
    }

    const kindOfBlock = new Map()
    const kindAt = (t) => {
      let lo = 0
      let hi = keyAt.length - 1
      let found = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (keyAt[mid][0] <= t) {
          found = mid
          lo = mid + 1
        } else hi = mid - 1
      }
      if (found === -1) found = 0
      if (!keyAt.length) return classify(rules, new Signals(), '')
      const key = keyAt[found][1]
      if (!kindOfBlock.has(key)) {
        const b = blocks.get(key)
        kindOfBlock.set(key, classify(rules, b.signals, b.prompt))
      }
      return kindOfBlock.get(key)
    }
    if (times.length) project.sessions++
    let last = null
    for (const [a, b] of activeSegments(times, idle)) {
      project.activeHours += (b - a) / HOUR
      const kind = kindAt(b - 1)
      if (last && last[1] === a && last[2] === kind) last[1] = b
      else {
        last = [a, b, kind]
        project.segments.push(last)
      }
    }
  }

  const readSub = async (file) => {
    const times = []
    let cwd = null
    const assistants = []
    let sessionId = file.session
    await readEntries(file.path, (entry) => {
      if (!cwd && typeof entry.cwd === 'string') cwd = entry.cwd
      if (!sessionId && entry.sessionId) sessionId = entry.sessionId
      const t = entry.timestamp ? Date.parse(entry.timestamp) : NaN
      if (!(t >= since)) return
      times.push(t)
      if (entry.type === 'assistant') assistants.push(entry)
    })
    if (!times.length) return
    const project =
      sessionProject.get(sessionId) || projectFor(cwd ? basename(projectRootOf(cwd)) : folderFallbackName(file.folder))
    project.subCount++
    for (const [a, b] of activeSegments(times, idle)) project.subHours += (b - a) / HOUR
    for (const entry of assistants) countAssistant(entry, project, true, null, [])
  }

  const pool = async (files, worker, width) => {
    let next = 0
    await Promise.all(
      Array.from({ length: width }, async () => {
        while (next < files.length) await worker(files[next++])
      }),
    )
  }
  await pool(mains, readMain, 6)
  await pool(subs, readSub, 6)

  const shown = [...projects.values()].filter((p) => !args.project || p.name.toLowerCase() === args.project)
  const allSegments = []
  const kinds = {}
  for (const p of shown) {
    unionInto(p.segments, (a, b, kind) => {
      p.hours += (b - a) / HOUR
      p.kinds[kind] = (p.kinds[kind] || 0) + (b - a) / HOUR
      allSegments.push([a, b, kind])
    })
  }
  const byHour = Array(24).fill(0)
  const byDay = {}
  let total = 0
  unionInto(allSegments, (a, b, kind) => {
    total += (b - a) / HOUR
    kinds[kind] = (kinds[kind] || 0) + (b - a) / HOUR
    for (let from = a; from < b; ) {
      const to = Math.min(b, (Math.floor(from / QUARTER) + 1) * QUARTER)
      const h = (to - from) / HOUR
      byHour[Number(hourFmt.format(from)) % 24] += h
      const day = dayFmt.format(from)
      byDay[day] = (byDay[day] || 0) + h
      from = to
    }
  })

  const mainOut = shown.reduce((s, p) => s + p.mainOut, 0)
  const subOut = shown.reduce((s, p) => s + p.subOut, 0)
  const models = {}
  for (const p of shown) for (const [model, counted] of Object.entries(p.models)) addCounts((models[model] ??= { messages: 0, outputTokens: 0 }), counted)
  const modelTotal = Object.values(models).reduce((s, m) => s + m.outputTokens, 0)
  const tools = shown.reduce((all, p) => addCounts(all, p.tools), {})
  const tokensByDay = {}
  for (const p of shown) for (const [day, counted] of Object.entries(p.tokensByDay)) addCounts((tokensByDay[day] ??= noTokens()), counted)
  const days = [...new Set([...Object.keys(byDay), ...Object.keys(tokensByDay)])].sort()
  const result = {
    from: dayFmt.format(since),
    to: dayFmt.format(Date.now()),
    idleMinutes: args.idle,
    files: mains.length + subs.length,
    unreadableLines: badLines,
    seconds: Math.round((Date.now() - started) / 100) / 10,
    totalHours: total,
    activeHours: shown.reduce((s, p) => s + p.activeHours, 0),
    subagentHours: shown.reduce((s, p) => s + p.subHours, 0),
    sessions: shown.reduce((s, p) => s + p.sessions, 0),
    subagents: shown.reduce((s, p) => s + p.subCount, 0),
    turns: shown.reduce((s, p) => s + p.turns, 0),
    tokens: shown.reduce((all, p) => addCounts(all, p.tokens), noTokens()),
    subagentShareOfOutput: mainOut + subOut ? subOut / (mainOut + subOut) : 0,
    projects: shown
      .filter((p) => p.hours > 0 || p.subCount > 0 || p.prompts > 0)
      .sort((a, b) => b.hours - a.hours || b.subHours - a.subHours)
      .map((p) => ({
        name: p.name,
        hours: p.hours,
        share: total ? p.hours / total : 0,
        activeHours: p.activeHours,
        subagentHours: p.subHours,
        sessions: p.sessions,
        subagents: p.subCount,
        subagentShareOfOutput: p.mainOut + p.subOut ? p.subOut / (p.mainOut + p.subOut) : 0,
        outputTokens: p.mainOut + p.subOut,
        tokens: p.tokens,
        turns: p.turns,
        prompts: p.prompts,
        toolCalls: p.toolCalls,
        kinds: p.kinds,
      })),
    models: Object.entries(models)
      .sort((a, b) => b[1].outputTokens - a[1].outputTokens)
      .map(([model, m]) => ({ model, messages: m.messages, outputTokens: m.outputTokens, share: modelTotal ? m.outputTokens / modelTotal : 0 })),
    tools: Object.entries(tools)
      .sort((a, b) => b[1] - a[1])
      .map(([tool, calls]) => ({ tool, calls })),
    kinds: Object.entries(kinds)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, hours]) => ({ kind, hours, share: total ? hours / total : 0 })),
    byHour: byHour.map((hours, hour) => ({ hour, hours, share: total ? hours / total : 0 })),
    byDay: days.map((day) => ({ day, hours: byDay[day] || 0, tokens: tokensByDay[day] || noTokens() })),
  }
  if (args.json) console.log(JSON.stringify(result, null, 2))
  else console.log(render(result))
}

function render(r) {
  const h = (x) => `${x.toFixed(1)} h`
  const pct = (x) => `${Math.round(x * 100)}%`
  const tokens = (x) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : `${Math.round(x / 1e3)}k`)
  const table = (head, rows) => {
    const all = [head, ...rows].map((row) => row.map(String))
    const width = head.map((_, i) => Math.max(...all.map((row) => row[i].length)))
    const line = (row) => row.map((c, i) => (i === 0 ? c.padEnd(width[i]) : c.padStart(width[i]))).join('  ')
    return [line(all[0]), width.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n')
  }
  const out = []
  out.push(`From ${r.from} to ${r.to}, pauses over ${r.idleMinutes} min not counted. ${r.files} files read in ${r.seconds} s.`)
  out.push('')
  out.push(
    table(
      ['Project', 'Wall-clock hours', 'Share', 'Active hours', 'Subagent hours', 'Sessions', 'Subagents', 'Subagent output', 'Prompts', 'Turns', 'Tool calls'],
      [
        ...r.projects.map((p) => [
          p.name,
          h(p.hours),
          pct(p.share),
          h(p.activeHours),
          h(p.subagentHours),
          p.sessions,
          p.subagents,
          pct(p.subagentShareOfOutput),
          p.prompts,
          p.turns,
          p.toolCalls,
        ]),
        [
          'Total',
          h(r.totalHours),
          '',
          h(r.activeHours),
          h(r.subagentHours),
          r.sessions,
          r.subagents,
          pct(r.subagentShareOfOutput),
          r.projects.reduce((s, p) => s + p.prompts, 0),
          r.turns,
          r.tools.reduce((s, t) => s + t.calls, 0),
        ],
      ],
    ),
  )
  out.push('Wall-clock hours count time spent in two sessions or projects at once only once; active hours add up sessions running side by side, subagent hours add up agents. A turn is one answer of the model.')
  const tokenRow = (t) => [tokens(t.input), tokens(t.output), tokens(t.cacheRead), tokens(t.cacheWrite)]
  out.push('')
  out.push(table(['Tokens', 'Input', 'Output', 'Cache read', 'Cache write'], [...r.projects.map((p) => [p.name, ...tokenRow(p.tokens)]), ['Total', ...tokenRow(r.tokens)]]))
  out.push('')
  out.push(table(['Model', 'Messages', 'Output tokens', 'Share'], r.models.map((m) => [m.model, m.messages, tokens(m.outputTokens), pct(m.share)])))
  out.push('')
  out.push(table(['Tool', 'Calls'], r.tools.map((t) => [t.tool, t.calls])))
  out.push('')
  out.push(table(['Kind of work', 'Hours', 'Share'], r.kinds.map((k) => [k.kind, h(k.hours), pct(k.share)])))
  out.push('')
  const peak = Math.max(...r.byHour.map((x) => x.hours), 1e-9)
  out.push(
    table(
      ['Hour', 'Hours', 'Share', ''],
      r.byHour.map((x) => [`${String(x.hour).padStart(2, '0')}h`, h(x.hours), pct(x.share), '#'.repeat(Math.round((x.hours / peak) * 30)).padEnd(30)]),
    ),
  )
  out.push('')
  out.push(table(['Day', 'Hours', 'Input', 'Output', 'Cache read', 'Cache write'], r.byDay.map((d) => [d.day, h(d.hours), ...tokenRow(d.tokens)])))
  return out.join('\n')
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
