import { join } from 'node:path';
import { answerProps, reply } from '../pages/props/routes.mjs';

const ROUTE = '/api/props/';

export function propsApi(main, pathsOfFile) {
  return {
    name: 'studio-props-shots',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const at = req.url.indexOf(ROUTE);
        if (at < 0) return next();
        let paths;
        try {
          paths = await pathsOfFile(join(main, decodeURIComponent(req.url.slice(1, at))));
        } catch (error) {
          return reply(res, 400, { error: error.message });
        }
        answerProps(req, res, req.url.slice(at + ROUTE.length - 1), { paths, readOnly: true });
      });
    },
  };
}
