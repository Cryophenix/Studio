import { desk, jsonOf, reply } from '../../engine/shared/desk.mjs';
import { detect } from './detect.mjs';
import { describe, mediaFor, openStudy, saveStudy, studyNames, takeName } from './store.mjs';

const ROUTE = '/api/study';

async function handle(req, res, url) {
  const asked = (word) => url.searchParams.get(word);
  if (req.method === 'GET' && url.pathname === '/list') return reply(res, 200, studyNames().map(describe));
  if (req.method === 'GET' && url.pathname === '/open') return reply(res, 200, openStudy(asked('name')));
  if (req.method === 'GET' && url.pathname === '/media') return reply(res, 200, mediaFor(asked('name'), takeName(asked('take'))));
  if (req.method === 'POST' && url.pathname === '/save') return reply(res, 200, saveStudy(await jsonOf(req)));
  if (req.method === 'POST' && url.pathname === '/detect') {
    const { name, take } = await jsonOf(req);
    const found = await detect(name, takeName(take));
    return reply(res, 200, { facts: found.facts, found: found.found, proposals: found.proposals });
  }
  reply(res, 404, { error: `GET ${ROUTE}/list, GET ${ROUTE}/open?name=, GET ${ROUTE}/media?name=&take=, POST ${ROUTE}/save, POST ${ROUTE}/detect` });
}

export const studyDesk = desk('studio-study', ROUTE, handle);
