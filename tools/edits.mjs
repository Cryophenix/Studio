import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export const WRITING = '.tmp';
export const EVERY_OWNER = null;
export const EDITS_ROUTE = '/@studio-edits';

export function moduleEdits(moduleGraph, ownerOf) {
  const changedAt = new Map(), listings = new Map();
  let lookedAt = Date.now();
  const forget = (modules) => { for (const module of modules) moduleGraph.invalidateModule(module); };
  return () => {
    const since = lookedAt, owners = new Set();
    lookedAt = Date.now();
    for (const [file, modules] of moduleGraph.fileToModulesMap) {
      if (file.startsWith('\0')) continue;
      const changed = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
      const touched = changedAt.has(file) ? changedAt.get(file) !== changed : changed > since;
      changedAt.set(file, changed);
      if (!touched) continue;
      owners.add(ownerOf(file));
      forget(modules);
    }
    const folders = new Set([...moduleGraph.fileToModulesMap.keys()].filter((file) => !file.startsWith('\0') && ownerOf(file) !== EVERY_OWNER).map((file) => dirname(file)));
    const grown = new Set();
    for (const folder of folders) {
      const listing = existsSync(folder) ? readdirSync(folder).filter((name) => !name.endsWith(WRITING)).sort().join('/') : '';
      if (listings.has(folder) && listings.get(folder) !== listing) grown.add(ownerOf(folder));
      listings.set(folder, listing);
    }
    for (const [file, modules] of moduleGraph.fileToModulesMap) if (grown.has(ownerOf(file))) forget(modules);
    return new Set([...owners, ...grown]);
  };
}
