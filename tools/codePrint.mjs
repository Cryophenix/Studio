import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { STUDIO } from '../config.mjs';

const SERVICE_CODE = [['tools', /\.(m?js)$/], ['props', /^routes\.mjs$/], ['.', /^config\.mjs$/]];

export function filesPrint(files) {
  return createHash('sha1').update(files.map((file) => {
    const stat = existsSync(file) ? statSync(file) : null;
    return `${file} ${stat ? `${stat.size} ${stat.mtimeMs}` : 'none'}`;
  }).join('\n')).digest('hex').slice(0, 12);
}

export function codePrint(studio = STUDIO) {
  const files = SERVICE_CODE.flatMap(([folder, pattern]) => readdirSync(join(studio, folder)).filter((name) => pattern.test(name)).sort().map((name) => join(studio, folder, name)));
  return filesPrint(files);
}
