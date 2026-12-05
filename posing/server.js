import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { TOOLS, folderOf, moves, readJson, run, save } from './store.mjs';

const ROUTE = '/api/posing';
const MOST = 32 * 1024 * 1024;
const SIDES = { front: 0, side: 90, back: 180, three: 35 };
const TYPES = { '.mp4': 'video/mp4', '.glb': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png' };

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function body(req) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MOST) chunks.push(chunk);
    });
    req.on('end', () => (size > MOST ? fail(new Error('the request is too large')) : done(JSON.parse(Buffer.concat(chunks).toString('utf8')))));
    req.on('error', fail);
  });
}

function serveFile(req, res, path) {
  const [name, ...rest] = path.split('/').filter(Boolean);
  const folder = folderOf(name);
  const file = normalize(join(folder, ...rest));
  if (!file.startsWith(folder + '/') || !existsSync(file) || !statSync(file).isFile()) return reply(res, 404, { error: `no file ${path}` });
  res.setHeader('Content-Type', TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', statSync(file).size);
  createReadStream(file).pipe(res);
}

async function lift({ move: name, n, png, box }) {
  const folder = folderOf(name);
  if (!Number.isInteger(n) || n < 1) throw new Error('a mark is numbered from 1');
  const { sam, python, lock, threads = 6 } = PROJECT.config.posing;
  if (!sam || !python || !lock || !TOOLS) throw new Error('SAM 3D Body is not set up: the project config names no posing { sam, python, lock, tools }');
  const [samDir, samPython, heavyLock] = [sam, python, lock].map((path) => resolve(PROJECT.root, path));
  if (!existsSync(samDir) || !existsSync(samPython)) throw new Error(`SAM 3D Body is not on this machine (looked for ${samDir} and ${samPython}, from posing in the project config)`);
  const move = readJson(join(folder, 'move.json'));
  for (const sub of ['frames', 'lifts']) mkdirSync(join(folder, sub), { recursive: true });
  const frame = join(folder, 'frames', `${n}.png`);
  writeFileSync(frame, Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'));
  const joints = join(folder, 'lifts', `${n}.joints.json`);
  const turn = move.turn ?? SIDES[move.camera?.side ?? 'three'] ?? 0;
  const began = Date.now();
  const args = [heavyLock, samPython, join(TOOLS, 'sam3d', 'lift.py'), frame, joints, `--turn=${turn}`, `--threads=${threads}`];
  if (box) args.push(`--box=${box.map((v) => Math.round(v)).join(',')}`);
  await run('flock', args, { cwd: samDir, env: { ...process.env, CUDA_VISIBLE_DEVICES: '', PYTHONPATH: '.' }, maxBuffer: 64 * 1024 * 1024 });
  await run('node', [join(TOOLS, 'joints-to-clip.mjs'), joints, `--out=${join(folder, 'lifts', `${n}.glb`)}`, `--name=pose-${n}`, '--smooth=0'], { cwd: PROJECT.root, maxBuffer: 64 * 1024 * 1024 });
  return { n, seconds: Math.round((Date.now() - began) / 1000) };
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://studio');
  try {
    if (req.method === 'GET' && url.pathname === '/moves') return reply(res, 200, moves());
    if (req.method === 'GET' && url.pathname.startsWith('/move/')) return serveFile(req, res, decodeURIComponent(url.pathname.slice('/move/'.length)));
    if (req.method === 'POST' && url.pathname === '/lift') return reply(res, 200, await lift(await body(req)));
    if (req.method === 'POST' && url.pathname === '/save') return reply(res, 200, await save(await body(req)));
    reply(res, 404, { error: `GET ${ROUTE}/moves, GET ${ROUTE}/move/<name>/<file>, POST ${ROUTE}/lift, POST ${ROUTE}/save` });
  } catch (error) {
    reply(res, 400, { error: String(error.stderr || error.message || error).trim().split('\n').slice(-6).join('\n') });
  }
}

export const posingDesk = () => ({
  name: 'studio-posing',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(ROUTE, handle);
  },
});
