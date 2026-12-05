#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/
const SKIP = /(^|[\\/])(node_modules|dist|build|\.git|coverage)([\\/]|$)/

const KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'do',
  'else', 'yield', 'await', 'case', 'throw',
])

export function findComments(src) {
  const found = []
  const n = src.length
  let i = 0
  let prev = ''
  let prevWord = ''
  const stack = []

  const starts = [0]
  for (let k = 0; k < n; k++) if (src[k] === '\n') starts.push(k + 1)
  const lineOf = (pos) => {
    let lo = 0, hi = starts.length - 1
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1 }
    return lo + 1
  }

  while (i < n) {
    const c = src[i]
    const d = src[i + 1]


    if (c === '"' || c === "'") {
      const quote = c
      i++
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '\n') break
        if (src[i] === quote) { i++; break }
        i++
      }
      prev = quote; prevWord = ''
      continue
    }

    if (c === '`') {
      i++
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') { stack.push('tpl'); i += 2; break }
        if (src[i] === '`') { i++; break }
        i++
      }
      prev = '`'; prevWord = ''
      continue
    }

    if (c === '}' && stack[stack.length - 1] === 'tpl') {
      stack.pop()
      i++
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') { stack.push('tpl'); i += 2; break }
        if (src[i] === '`') { i++; break }
        i++
      }
      prev = '`'; prevWord = ''
      continue
    }

    if (c === '/' && d === '/') {
      const start = i
      while (i < n && src[i] !== '\n') i++
      found.push({ pos: start, end: i, line: lineOf(start), text: src.slice(start, i).trim() })
      continue
    }

    if (c === '/' && d === '*') {
      const start = i
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      found.push({ pos: start, end: Math.min(i, n), line: lineOf(start), text: src.slice(start, Math.min(i, n)).split('\n')[0].trim() })
      prev = '/'; prevWord = ''
      continue
    }

    if (c === '/') {
      const regexOk = prev === '' || '(,=:[!&|?{};+-*%~^<>'.includes(prev) || KEYWORDS.has(prevWord)
      if (regexOk) {
        i++
        let cls = false
        while (i < n) {
          if (src[i] === '\\') { i += 2; continue }
          if (src[i] === '[') cls = true
          else if (src[i] === ']') cls = false
          else if (src[i] === '/' && !cls) { i++; break }
          else if (src[i] === '\n') break
          i++
        }
        prev = '/'; prevWord = ''
        continue
      }
      prev = '/'; prevWord = ''
      i++
      continue
    }

    if (/[A-Za-z_$]/.test(c)) {
      let j = i
      while (j < n && /[\w$]/.test(src[j])) j++
      prevWord = src.slice(i, j)
      prev = src[j - 1]
      i = j
      continue
    }

    if (!/\s/.test(c)) { prev = c; prevWord = '' }
    i++
  }
  return found
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

let raw = ''
if (invokedDirectly) process.stdin.on('data', (c) => { raw += c })
if (invokedDirectly) process.stdin.on('end', () => {
  let file
  try {
    const payload = JSON.parse(raw || '{}')
    file = payload.tool_response?.filePath || payload.tool_input?.file_path
  } catch { process.exit(0) }

  if (!file || !CODE.test(file) || SKIP.test(file)) process.exit(0)

  let src
  try { src = readFileSync(file, 'utf8') } catch { process.exit(0) }

  const comments = findComments(src)
  if (!comments.length) process.exit(0)

  const shown = comments.slice(0, 10)
  const lines = shown.map((c) => `  ${file}:${c.line}  ${c.text.slice(0, 100)}`)
  const more = comments.length > shown.length ? `\n  ...and ${comments.length - shown.length} more` : ''

  process.stderr.write(
    `This repo allows no code comments, except for maths, bitshifts and machine-read directives (eslint-disable, @ts-expect-error, prettier-ignore, pragmas).\n` +
    `${comments.length} comment${comments.length === 1 ? '' : 's'} found in the file you just wrote:\n` +
    `${lines.join('\n')}${more}\n\n` +
    `Remove every one that is not such an exception. Names and structure carry the meaning.\n` +
    `A fact the code cannot tell (a measurement, a rejected alternative, a constraint) becomes one line in the nearest README.md, or where the project's CLAUDE.md says such facts go.\n`,
  )
  process.exit(2)
})
