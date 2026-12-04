import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAIN_DESIGN } from '../tools/checkout.mjs';
import { answerProps, reply } from './routes.mjs';
import { picturesFolder, picturesManifest } from './pictures.mjs';

const DESIGN = resolve(fileURLToPath(new URL('../../design/', import.meta.url)));
const GENERATORS = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ASSETS = join(DESIGN, 'assets');
const CATALOGUE = join(DESIGN, 'catalogue');
const REGIONS = join(DESIGN, 'regions');
const PICTURES = picturesFolder(DESIGN);
const PICTURES_LOG = join(GENERATORS, 'shots', 'prop-pictures.log');
const ROUTE = '/api/props/';
const CHANGED_EVENT = 'studio:props';
const PICTURES_EVENT = 'studio:pictures';
const CHANGES_SETTLE_MS = 400;

let makingPictures = null;

function makePictures(req, res, server) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'POST only' });
  if (makingPictures) return reply(res, 200, { started: 'The pictures are already being made.' });
  mkdirSync(join(GENERATORS, 'shots'), { recursive: true });
  const log = openSync(PICTURES_LOG, 'w');
  makingPictures = spawn(process.execPath, ['tools/propPictures.mjs'], { cwd: GENERATORS, stdio: ['ignore', log, log] });
  makingPictures.on('exit', (code) => {
    makingPictures = null;
    server.ws.send({ type: 'custom', event: PICTURES_EVENT, data: { code } });
  });
  reply(res, 200, { started: 'Making the missing pictures; they appear as they are done (log: studio/shots/prop-pictures.log).' });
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
    const more = { '/pictures/make': (req, res) => makePictures(req, res, server) };
    const listed = () => ({ picturesBusy: Boolean(makingPictures) });
    server.middlewares.use((req, res, next) => {
      const at = req.url.indexOf(ROUTE);
      if (at < 0) return next();
      answerProps(req, res, req.url.slice(at + ROUTE.length - 1), { design: DESIGN, mainDesign: resolve(MAIN_DESIGN), more, listed });
    });
    for (const dir of [ASSETS, CATALOGUE, PICTURES, REGIONS]) mkdirSync(dir, { recursive: true });
    server.watcher.add([ASSETS, CATALOGUE, PICTURES, REGIONS]);
    const catalogueChanged = settled(server, CHANGED_EVENT), picturesChanged = settled(server, PICTURES_EVENT);
    const changed = (file) => {
      const path = resolve(file);
      if (path === resolve(picturesManifest(DESIGN))) return picturesChanged();
      if (((path.startsWith(CATALOGUE + sep) || path.startsWith(REGIONS + sep)) && path.endsWith('.json')) || (path.startsWith(ASSETS + sep) && path.toLowerCase().endsWith('.glb'))) catalogueChanged();
    };
    for (const event of ['add', 'change', 'unlink']) server.watcher.on(event, changed);
  },
});
