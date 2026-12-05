import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const EXPORT_MANIFEST = 'studio-export.json';
export const exportHash = (file) => createHash('sha256').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
