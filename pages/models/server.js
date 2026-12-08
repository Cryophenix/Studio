import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../../config.mjs';
import { bytesOf, desk, inside, reply } from '../../engine/shared/desk.mjs';
import { modelReport } from './report.mjs';

const ROUTE = '/api/models';
const DROPPED = join(PROJECT.out, 'models', 'dropped');

const reportOf = (file) => modelReport(file, { shown: inProject(PROJECT, file), studio: studioCommand('').trim() });

async function handle(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/report') return reply(res, 200, reportOf(inside(PROJECT.root, url.searchParams.get('path'))));
  if (req.method === 'POST' && url.pathname === '/drop') {
    const name = basename(url.searchParams.get('name') ?? '');
    if (!/\.glb$/i.test(name)) throw new Error('a dropped file is a .glb');
    mkdirSync(DROPPED, { recursive: true });
    const file = join(DROPPED, name);
    writeFileSync(file, await bytesOf(req));
    return reply(res, 200, reportOf(file));
  }
  reply(res, 404, { error: `GET ${ROUTE}/report?path=<file from the project root>, POST ${ROUTE}/drop?name=<file.glb> with the bytes` });
}

export const modelsDesk = desk('studio-models', ROUTE, handle);
