import { spawn } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import * as z from 'zod/v4';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { fit, readPng } from './png.mjs';

const OWN_STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_WIDTH = 960;
const PREVIEW_LEAST_WIDTH = 320;
const PREVIEW_MARGIN = 0.95;
const PREVIEW_QUALITY = 62;
const MADE_PREFIX = 'mcp-';
const MADE_HERE = new RegExp(`^${MADE_PREFIX}[0-9a-z]{8}(?:[.-]|$)`);
const MADE_KEPT_MS = 30 * 60 * 1000;
const ANSWER_BUDGET_BYTES = 38000;
const MAX_PICTURES = 4;
const TAIL_LINES = 40;
const SHEET_LINE = /^\s*sheet (\S.*?)\s+\(/gm;

const rootField = z.string().describe('the absolute path of your checkout (your worktree, or the main checkout): the one you edit and shoot');
const argsField = z.array(z.string()).default([]).describe('flags as on the command line, one word each: ["--size", "800x450", "--fx", "a,-b"]');

function studioOf(root) {
  if (!isAbsolute(root) || !existsSync(join(root, 'studio.config.mjs'))) throw new Error(`root must be the absolute path of a checkout holding studio.config.mjs, got ${root}`);
  const own = join(realpathSync(root), 'studio', 'bin', 'studio.mjs');
  return existsSync(own) ? own : join(OWN_STUDIO, 'bin', 'studio.mjs');
}

function run(root, verb, args) {
  const studio = studioOf(root);
  return new Promise((done) => {
    const child = spawn(process.execPath, [studio, ...verb, ...args], { cwd: root, env: { ...process.env, STUDIO_PROJECT: realpathSync(root) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let text = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { text += chunk; });
    child.stderr.on('data', (chunk) => { text += chunk; });
    child.on('error', (error) => done({ code: 1, text: String(error.message) }));
    child.on('close', (code) => done({ code: code ?? 1, text }));
  });
}

const tail = (text) => text.trim().split('\n').slice(-TAIL_LINES).join('\n');

function previewOf(file, budget) {
  const picture = readPng(file);
  let width = Math.min(PREVIEW_WIDTH, picture.width);
  let quality = PREVIEW_QUALITY;
  for (;;) {
    const small = fit(picture, width);
    const data = jpeg.encode({ data: small.pixels, width: small.width, height: small.height }, quality).data;
    if (data.length <= budget || width <= PREVIEW_LEAST_WIDTH) return { type: 'image', data: data.toString('base64'), mimeType: 'image/jpeg' };
    width = Math.max(PREVIEW_LEAST_WIDTH, Math.round(width * Math.sqrt(budget / data.length) * PREVIEW_MARGIN));
    quality = Math.max(40, quality - 4);
  }
}

function pruneMade(folder) {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder).filter((entry) => MADE_HERE.test(entry))) {
    const path = join(folder, name);
    const made = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (made && Date.now() - made > MADE_KEPT_MS) rmSync(path, { recursive: true, force: true });
  }
}

function picturesIn(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.png')).sort().map((name) => join(folder, name));
}

function outcome(text, pictures, failed) {
  const content = [{ type: 'text', text: tail(text) }];
  const shown = pictures.slice(0, MAX_PICTURES);
  for (const file of shown) content.push(previewOf(file, Math.floor(ANSWER_BUDGET_BYTES / shown.length)));
  if (pictures.length) content.push({ type: 'text', text: `full-size files (read one for detail):\n${pictures.join('\n')}${pictures.length > shown.length ? `\n(${pictures.length - shown.length} more not shown above)` : ''}` });
  return { content, isError: failed };
}

const tools = [
  {
    name: 'look',
    description: 'Shoots named views through the shot service and returns the contact sheet as a small picture, with the path of the full-size file. Views are camera paths (ford/ford/crossing), x,y,level,heading,pitch[,lens], page:<path>, asset:<ID>. Several page: views give one sheet each, <name>-1, <name>-2. An open page is kept for your checkout, so a second call is fast and a code edit is swapped in place. Add "--fresh" for a picture a card is judged on.',
    input: {
      root: rootField,
      views: z.array(z.string()).min(1).describe('the views, one per item'),
      steps: z.array(z.record(z.string(), z.unknown())).optional().describe('for one page: view, what to play on the page before and between pictures, as look --steps takes them: [{ "eval": "window.studioMotion.frame(90)" }, { "shoot": "1.5 s" }, ...]. With "--keep" in args the page stays open and the next call on the same address loads nothing: only for steps that leave nothing behind, such as a jump to a frame'),
      args: argsField,
    },
    async handle({ root, views, steps, args }) {
      const named = args.includes('--name') ? [] : ['--name', `${MADE_PREFIX}${Date.now().toString(36)}`];
      const file = steps ? join(tmpdir(), `studio-mcp-steps-${process.pid}-${Date.now().toString(36)}.json`) : null;
      if (file) writeFileSync(file, JSON.stringify(steps));
      const { code, text } = await run(root, ['look'], [...views, ...named, ...(file ? ['--steps', file] : []), ...args]).finally(() => file && rmSync(file, { force: true }));
      const sheets = [...new Set([...text.matchAll(SHEET_LINE)].map((line) => resolve(root, line[1])))];
      const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
      const found = sheets.length ? sheets : out ? picturesIn(resolve(root, out)) : [];
      const answer = outcome(text, found.filter((file) => existsSync(file) && statSync(file).size > 0), code !== 0);
      if (sheets.length && named.length) pruneMade(dirname(sheets[0]));
      return answer;
    },
  },
  {
    name: 'cameras',
    description: 'Lists the named cameras of the scenes (the tree of places), or those under one path. Use the paths with `look`.',
    input: { root: rootField, path: z.string().optional().describe('a place path such as ford/ford; leave out for the whole tree') },
    async handle({ root, path }) {
      const { code, text } = await run(root, ['look'], ['--tree', ...(path ? [path] : [])]);
      return outcome(text, [], code !== 0);
    },
  },
  {
    name: 'measure',
    description: 'Counts and times a view through `perf` (triangles, draws, frame times when drawn on the card). Counts hold on any machine; times only beside a run on the same machine, and only the orchestrator should read milliseconds.',
    input: { root: rootField, views: z.array(z.string()).min(1), args: argsField },
    async handle({ root, views, args }) {
      const { code, text } = await run(root, ['perf'], [...views, ...args]);
      return outcome(text, [], code !== 0);
    },
  },
  {
    name: 'queue',
    description: 'What the shot service is running and what waits, in seconds, and which pages it keeps. With cancel set, drops every sheet of your checkout that is running or waiting.',
    input: { root: rootField, cancel: z.boolean().default(false) },
    async handle({ root, cancel }) {
      const { code, text } = await run(root, ['look'], cancel ? ['--cancel', 'mine'] : ['--queue']);
      return outcome(text, [], code !== 0);
    },
  },
];

function makeServer() {
  const server = new McpServer({ name: 'studio', version: '1.0.0' }, { capabilities: { tools: {} } });
  for (const tool of tools) {
    server.registerTool(tool.name, { description: tool.description, inputSchema: z.object(tool.input) }, async (input) => {
      try {
        return await tool.handle(input);
      } catch (error) {
        return { content: [{ type: 'text', text: String(error.message ?? error) }], isError: true };
      }
    });
  }
  return server;
}

serveStdio(makeServer);
