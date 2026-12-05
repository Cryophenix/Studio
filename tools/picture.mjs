import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { flag, oneOf, readCommand } from './cli.mjs';
import { PROJECT } from '../config.mjs';
import { failing } from '../pipeline/intake/run.mjs';
import { openRouterPicture, send, shown } from '../pipeline/intake/services.mjs';

const ROOT = PROJECT.root;
const GPT = join(PROJECT.content, 'gpt');
const LOG = join(GPT, 'log.json');
const RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const PICTURE = {
  name: 'picture',
  usage: `usage: studio picture <name> "<prompt>" [flags]
  makes one picture through OpenRouter into <content>/gpt/<folder>/<name>.<png|jpg|webp>, and logs prompt, cost and answer in <content>/gpt/log.json`,
  flags: [
    flag('--folder <name>', 'the folder under <content>/gpt/', { default: 'look' }),
    flag('--ratio <w:h>', 'the shape of the picture', { default: '16:9', as: oneOf(...RATIOS) }),
    flag('--ref <file>', 'a picture to show the model (style, layout, a character); repeat for several', { many: true, as: resolve }),
    flag('--model <id>', 'an OpenRouter model that draws', { default: 'openai/gpt-5.4-image-2' }),
    flag('--dry-run', 'prints the request that would be sent, its key left out, and sends nothing'),
  ],
  notes: 'reads OPENROUTER_API_KEY from the environment; a refusal prints the model\'s own words and exits 1',
  check: (options) => {
    if (options.args.length !== 2) throw new Error('give a name and a prompt');
    const [name, prompt] = options.args;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('a name is lower-case words joined by dashes');
    for (const file of options.ref ?? []) if (!MIME[extname(file).toLowerCase()] || !existsSync(file)) throw new Error(`no picture at ${file}`);
    return { ...options, name, prompt, refs: options.ref ?? [] };
  },
};

const dataUrl = (file) => `data:${MIME[extname(file).toLowerCase()]};base64,${readFileSync(file).toString('base64')}`;

const requestOf = ({ prompt, refs, ratio, model }) => openRouterPicture(model, [{ type: 'text', text: prompt }, ...refs.map((file) => ({ type: 'image_url', image_url: { url: dataUrl(file) } }))], ratio);

async function draw(options) {
  const response = await send(requestOf(options), { failing: false });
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
if (options.dryRun) {
  console.log(`${shown(requestOf(options))}\n  into ${relative(ROOT, join(GPT, options.folder))}/${options.name}.<png|jpg|webp>`);
  process.exit(0);
}
await failing('picture', async () => {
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
  if (!file) process.exitCode = 1;
});
