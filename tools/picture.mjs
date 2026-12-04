import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, oneOf, readCommand } from './cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GPT = join(ROOT, 'design', 'gpt');
const LOG = join(GPT, 'log.json');
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const PICTURE = {
  name: 'picture',
  usage: `usage: pnpm picture -- <name> "<prompt>" [flags]
  makes one picture through OpenRouter into design/gpt/<folder>/<name>.<png|jpg|webp>, and logs prompt, cost and answer in design/gpt/log.json`,
  flags: [
    flag('--folder <name>', 'the folder under design/gpt/', { default: 'look' }),
    flag('--ratio <w:h>', 'the shape of the picture', { default: '16:9', as: oneOf(...RATIOS) }),
    flag('--ref <file>', 'a picture to show the model (style, layout, a character); repeat for several', { many: true, as: resolve }),
    flag('--model <id>', 'an OpenRouter model that draws', { default: 'openai/gpt-5.4-image-2' }),
  ],
  notes: 'reads OPENROUTER_API_KEY from the .env at the root; a refusal prints the model\'s own words and exits 1',
  check: (options) => {
    if (options.args.length !== 2) throw new Error('give a name and a prompt');
    const [name, prompt] = options.args;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('a name is lower-case words joined by dashes');
    for (const file of options.ref ?? []) if (!MIME[extname(file).toLowerCase()] || !existsSync(file)) throw new Error(`no picture at ${file}`);
    return { ...options, name, prompt, refs: options.ref ?? [] };
  },
};

function apiKey() {
  const env = join(ROOT, '.env');
  const line = existsSync(env) && readFileSync(env, 'utf8').split(/\r?\n/).find((text) => text.split('=')[0].trim() === 'OPENROUTER_API_KEY');
  if (!line) throw new Error('OPENROUTER_API_KEY is missing from the .env at the root');
  return line.slice(line.indexOf('=') + 1).trim().replace(/^"|"$/g, '');
}

const dataUrl = (file) => `data:${MIME[extname(file).toLowerCase()]};base64,${readFileSync(file).toString('base64')}`;

async function draw({ prompt, refs, ratio, model }) {
  const content = [{ type: 'text', text: prompt }, ...refs.map((file) => ({ type: 'image_url', image_url: { url: dataUrl(file) } }))];
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], modalities: ['image', 'text'], image_config: { aspect_ratio: ratio }, usage: { include: true } }),
  });
  const reply = await response.json().catch(() => ({}));
  const message = reply.choices?.[0]?.message;
  const said = [reply.error?.message, reply.error?.metadata?.raw, message?.refusal, message?.content, reply.choices?.[0]?.finish_reason && `finish: ${reply.choices[0].finish_reason}`].filter(Boolean).join(' | ');
  const image = message?.images?.[0]?.image_url?.url;
  return { image, said: said || (response.ok ? '' : `HTTP ${response.status}`), cost: reply.usage?.cost ?? null };
}

function writeImage(folder, name, url) {
  const [, mime, data] = url.match(/^data:image\/([a-z]+);base64,(.*)$/s);
  const file = join(GPT, folder, `${name}.${mime.replace('jpeg', 'jpg')}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(data, 'base64'));
  return relative(ROOT, file);
}

const options = readCommand(PICTURE);
const started = Date.now();
const { image, said, cost } = await draw(options);
const file = image ? writeImage(options.folder, options.name, image) : null;
const seconds = Math.round((Date.now() - started) / 100) / 10;
const log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : [];
log.push({ at: new Date().toISOString(), name: options.name, model: options.model, ratio: options.ratio, prompt: options.prompt, refs: options.refs.map((ref) => relative(ROOT, ref)), file, cost, seconds, said });
mkdirSync(GPT, { recursive: true });
writeFileSync(LOG, JSON.stringify(log, null, 1) + '\n');
const spent = log.reduce((sum, entry) => sum + (entry.cost ?? 0), 0);
console.log(file ? `wrote ${file}` : 'no picture', `| ${seconds} s | cost ${cost ?? '?'} $ | spent so far ${spent.toFixed(3)} $`);
if (said) console.log(`the model said: ${said}`);
process.exit(file ? 0 : 1);
