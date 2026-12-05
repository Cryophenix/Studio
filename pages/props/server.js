import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { PROJECT, STUDIO } from '../../config.mjs';
import { PROPOSALS, answerProps, reply } from './routes.mjs';
import { picturesManifest } from './pictures.mjs';
import { placesManifest } from '../scenes/pictures.mjs';

const ASSETS = join(PROJECT.content, 'assets');
const CATALOGUE = join(PROJECT.content, 'catalogue');
const REGIONS = join(PROJECT.content, 'regions');
const OFFERED = join(PROJECT.content, PROPOSALS);
const PICTURES = PROJECT.pictures;
const ROUTE = '/api/props/';
const CHANGED_EVENT = 'studio:props';
const PICTURES_EVENT = 'studio:pictures';
const CHANGES_SETTLE_MS = 400;

let makingPictures = null;

function makePictures(req, res, server, tool) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' });
  if (makingPictures) return reply(res, 200, { started: 'Pictures are already being made.' });
  mkdirSync(PROJECT.shots, { recursive: true });
  const logFile = join(PROJECT.shots, `${tool}.log`), log = openSync(logFile, 'w');
  makingPictures = spawn(process.execPath, [join(STUDIO, 'tools', `${tool}.mjs`)], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, stdio: ['ignore', log, log] });
  makingPictures.on('exit', (code) => {
    makingPictures = null;
    server.ws.send({ type: 'custom', event: PICTURES_EVENT, data: { code } });
  });
  reply(res, 200, { started: `Making the missing pictures; they appear as they are done (log: ${logFile}).` });
}

function settled(server, event) {
  let pending = null;
  return () => {
    clearTimeout(pending);
    pending = setTimeout(() => server.ws.send({ type: 'custom', event }), CHANGES_SETTLE_MS);
  };
}

export const propsDesk = () => ({
  name: 'studio-props',
  apply: 'serve',
  configureServer(server) {
    const more = { '/pictures/make': (req, res) => makePictures(req, res, server, 'propPictures'), '/place-pictures/make': (req, res) => makePictures(req, res, server, 'scenePictures') };
    const listed = () => ({ picturesBusy: Boolean(makingPictures) });
    server.middlewares.use((req, res, next) => {
      const at = req.url.indexOf(ROUTE);
      if (at < 0) return next();
      answerProps(req, res, req.url.slice(at + ROUTE.length - 1), { paths: PROJECT, more, listed });
    });
    for (const dir of [ASSETS, CATALOGUE, PICTURES, REGIONS]) mkdirSync(dir, { recursive: true });
    server.watcher.add([ASSETS, CATALOGUE, PICTURES, REGIONS, OFFERED]);
    const catalogueChanged = settled(server, CHANGED_EVENT), picturesChanged = settled(server, PICTURES_EVENT);
    const changed = (file) => {
      const path = resolve(file);
      if (path === resolve(picturesManifest(PROJECT)) || path === resolve(placesManifest(PROJECT))) return picturesChanged();
      if (((path.startsWith(CATALOGUE + sep) || path.startsWith(REGIONS + sep)) && path.endsWith('.json')) || ((path.startsWith(ASSETS + sep) || path.startsWith(OFFERED + sep)) && path.toLowerCase().endsWith('.glb'))) catalogueChanged();
    };
    for (const event of ['add', 'change', 'unlink']) server.watcher.on(event, changed);
  },
});
