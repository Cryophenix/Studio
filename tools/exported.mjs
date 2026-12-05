import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const EXPORT_MANIFEST = 'studio-export.json';
export const exportTextHash = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
export const exportHash = (file) => exportTextHash(readFileSync(file, 'utf8'));
