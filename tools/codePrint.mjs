import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT, STUDIO } from '../config.mjs';
import { codeFiles } from '../pipeline/bake/inputs.mjs';

export function filesPrint(files) {
  return createHash('sha1').update(files.map((file) => {
    const stat = existsSync(file) ? statSync(file) : null;
    return `${file} ${stat ? `${stat.size} ${stat.mtimeMs}` : 'none'}`;
  }).join('\n')).digest('hex').slice(0, 12);
}

export const serverCode = (studio, entry) => codeFiles(join(studio, 'tools', entry));

export const codePrint = () => filesPrint([...serverCode(STUDIO, 'service.mjs'), join(PROJECT.root, 'studio.config.mjs')]);
