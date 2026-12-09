import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../../config.mjs';
import { bytesOf, desk, inside, reply } from '../../engine/shared/desk.mjs';
import { modelReport } from './report.mjs';

const ROUTE = '/api/models';
const STUDIO = studioCommand('').trim();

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
  reply(res, 404, { error: `GET ${ROUTE}/report?path=<file from the project root>, POST ${ROUTE}/drop?name=<file.glb|.vrm> with the bytes` });
}

export const modelsDesk = desk('studio-models', ROUTE, handle);
