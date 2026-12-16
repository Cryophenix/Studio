import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PROJECT, STUDIO as STUDIO_FOLDER, inProject, studioCommand } from '../../config.mjs';
import { bytesOf, desk, inside, jsonOf, reply } from '../../engine/shared/desk.mjs';
import { modelFiles, modelPictureFile, modelPicturesListing } from './pictures.mjs';
import { modelReport } from './report.mjs';
import { modelKinds } from './kinds.mjs';
import { readPlan, setPlanStatus } from './plan.mjs';

const ROUTE = '/api/models';
const STUDIO = studioCommand('').trim();
const PICTURES_TOOL = 'modelPictures';

let makingPictures = null;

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

async function handle(req, res, url) {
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
  if (req.method === 'GET' && url.pathname === '/plan') return reply(res, 200, readPlan(PROJECT));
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
  reply(res, 404, { error: `GET ${ROUTE}/report?path=<file from the project root>, POST ${ROUTE}/drop?name=<file.glb|.vrm> with the bytes, GET ${ROUTE}/plan, POST ${ROUTE}/plan with { id, status }, GET ${ROUTE}/kinds, GET ${ROUTE}/pictures, GET ${ROUTE}/picture?path=<file>, POST ${ROUTE}/pictures/make` });
}

export const modelsDesk = desk('studio-models', ROUTE, handle);
