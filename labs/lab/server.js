import { PROJECT, inProject } from '../../config.mjs';
import { desk, jsonOf, reply } from '../../engine/shared/desk.mjs';
import { keepSet, makeDefault } from './scaffold.mjs';

const ROUTE = '/api/lab';

async function handle(req, res, url) {
  if (req.method === 'POST' && url.pathname === '/keep') return reply(res, 200, { written: inProject(PROJECT, keepSet(PROJECT, await jsonOf(req))) });
  if (req.method === 'POST' && url.pathname === '/default') return reply(res, 200, { written: inProject(PROJECT, makeDefault(PROJECT, await jsonOf(req))) });
  reply(res, 404, { error: `POST ${ROUTE}/keep {lab, effect, name, values}, POST ${ROUTE}/default {lab, effect, values}` });
}

export const labDesk = desk('studio-lab', ROUTE, handle);
