import { join } from 'node:path';
import { answerProps, reply } from '../props/routes.mjs';

const ROUTE = '/studio/api/props/';

export function propsApi(main, rootOf) {
  const mainDesign = join(main, 'design');
  return {
    name: 'studio-props-shots',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const at = req.url.indexOf(ROUTE);
        if (at < 0) return next();
        let design;
        try {
          design = join(rootOf(decodeURIComponent(req.url.slice(1, at))), 'design');
        } catch (error) {
          return reply(res, 400, { error: error.message });
        }
        answerProps(req, res, req.url.slice(at + ROUTE.length - 1), { design, mainDesign, readOnly: true });
      });
    },
  };
}
