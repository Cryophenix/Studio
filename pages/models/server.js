import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT, STUDIO as STUDIO_FOLDER, inProject, studioCommand } from '../../config.mjs';
import { bytesOf, desk, inside, jsonOf, reply } from '../../engine/shared/desk.mjs';
import { modelFiles, modelPictureFile, modelPicturesListing } from './pictures.mjs';
import { modelReport } from './report.mjs';
import { modelKinds } from './kinds.mjs';
import { setPlanStatus } from './plan.mjs';

const ROUTE = '/api/models';
const STUDIO = studioCommand('').trim();
const PICTURES_TOOL = 'modelPictures';
const HEADS = join(PROJECT.content, 'kit', 'gallery', 'headFit.mjs');

let makingPictures = null;
const headJobs = new Map();

function picturesNow() {
  const pictures = modelPicturesListing(PROJECT);
  return { pictures, missing: modelFiles(PROJECT).filter((path) => !pictures[path]?.current).length, busy: Boolean(makingPictures) };
}

function makePictures(res) {
  if (makingPictures) return reply(res, 200, { started: 'Pictures are already being made.' });
  mkdirSync(PROJECT.shots, { recursive: true });
  const logFile = join(PROJECT.shots, `${PICTURES_TOOL}.log`), log = openSync(logFile, 'w');
  makingPictures = spawn(process.execPath, [join(STUDIO_FOLDER, 'tools', `${PICTURES_TOOL}.mjs`)], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, stdio: ['ignore', log, log] });
  makingPictures.on('exit', () => { makingPictures = null; });
  reply(res, 200, { started: `Making the missing pictures; they appear as they are done (log: ${logFile}).` });
}

const secondsSince = (moment) => Math.round((Date.now() - moment) / 1000);

function headNow(tool, character) {
  const fit = tool.read(character), job = headJobs.get(character);
  if (!job) return { fit, job: null };
  const { state, step, error, began, ended } = job;
  return { fit, job: { state, step, error, seconds: secondsSince(began), ...(ended && { ago: secondsSince(ended) }) } };
}

function buildHead(tool, { character, scale, move }) {
  if (headJobs.get(character)?.state === 'building') throw new Error('this body is already being built');
  const job = { state: 'building', step: 'Saving', began: Date.now() };
  headJobs.set(character, job);
  tool.save(character, { scale, move }, (step) => { job.step = step; })
    .then(() => { job.state = 'done'; }, (error) => Object.assign(job, { state: 'failed', error: error.message }))
    .finally(() => { job.ended = Date.now(); });
}

async function headDesk(req, res, url) {
  const tool = existsSync(HEADS) ? await import(pathToFileURL(HEADS)) : null;
  const asked = req.method === 'POST' ? await jsonOf(req) : { character: url.searchParams.get('character') ?? '' };
  if (!tool?.read(asked.character)) return reply(res, 404, { error: `no head to move for ${asked.character}` });
  if (req.method === 'POST') buildHead(tool, asked);
  reply(res, 200, headNow(tool, asked.character));
}

async function handle(req, res, url) {
  if (url.pathname === '/head') return headDesk(req, res, url);
  if (req.method === 'GET' && url.pathname === '/report') {
    const file = inside(PROJECT.root, url.searchParams.get('path'));
    return reply(res, 200, modelReport(file, { shown: inProject(PROJECT, file), studio: STUDIO }));
  }
  if (req.method === 'POST' && url.pathname === '/drop') {
    const name = basename(url.searchParams.get('name') ?? '');
    if (!/\.(glb|vrm)$/i.test(name)) throw new Error('the rig check reads a .glb or a .vrm');
    const folder = mkdtempSync(join(tmpdir(), 'studio-models-'));
    try {
      const file = join(folder, name);
      writeFileSync(file, await bytesOf(req));
      return reply(res, 200, modelReport(file, { shown: `dropped/${name}`, studio: STUDIO }));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
  if (req.method === 'POST' && url.pathname === '/plan') return reply(res, 200, setPlanStatus(PROJECT, await jsonOf(req)));
  if (req.method === 'GET' && url.pathname === '/kinds') return reply(res, 200, modelKinds(PROJECT));
  if (req.method === 'GET' && url.pathname === '/pictures') return reply(res, 200, picturesNow());
  if (req.method === 'POST' && url.pathname === '/pictures/make') return makePictures(res);
  if (req.method === 'GET' && url.pathname === '/picture') {
    const file = modelPictureFile(PROJECT, url.searchParams.get('path') ?? '');
    if (!existsSync(file)) return reply(res, 404, { error: 'no picture of this file: studio model-pictures makes them' });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', url.searchParams.has('k') ? 'max-age=31536000, immutable' : 'no-store');
    return res.end(readFileSync(file));
  }
  reply(res, 404, { error: `GET ${ROUTE}/report?path=<file from the project root>, POST ${ROUTE}/drop?name=<file.glb|.vrm> with the bytes, POST ${ROUTE}/plan with { table, row, column, status }, GET ${ROUTE}/kinds, GET ${ROUTE}/head?character=<id>, POST ${ROUTE}/head with { character, scale, move }, GET ${ROUTE}/pictures, GET ${ROUTE}/picture?path=<file>, POST ${ROUTE}/pictures/make` });
}

export const modelsDesk = desk('studio-models', ROUTE, handle);
