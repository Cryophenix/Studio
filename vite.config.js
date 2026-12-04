import { bakedModels } from './bake/server.js';
import { propsDesk } from './props/server.js';
import { inboxDesk } from './inbox/server.js';
import { posingDesk } from './posing/server.js';
import { projectPlugins } from './config.mjs';

export default async () => ({ plugins: [bakedModels(), propsDesk(), inboxDesk(), posingDesk(), ...(await projectPlugins())], server: { host: '127.0.0.1', fs: { allow: ['..'] }, watch: { ignored: ['**/baked/**', '**/shots/**'] } } });
