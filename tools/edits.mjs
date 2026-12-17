import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export const WRITING = '.tmp';
export const EVERY_OWNER = null;

export function moduleEdits(moduleGraph, ownerOf) {
  const changedAt = new Map(), listings = new Map();
  let lookedAt = Date.now();
  return () => {
    const since = lookedAt, files = new Map(), grown = new Map();
    lookedAt = Date.now();
    for (const file of moduleGraph.fileToModulesMap.keys()) {
      if (file.startsWith('\0')) continue;
      const changed = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
      const touched = changedAt.has(file) ? changedAt.get(file) !== changed : changed > since;
      changedAt.set(file, changed);
      if (touched) files.set(file, ownerOf(file));
    }
    const folders = new Set([...moduleGraph.fileToModulesMap.keys()].filter((file) => !file.startsWith('\0') && ownerOf(file) !== EVERY_OWNER).map((file) => dirname(file)));
    for (const folder of folders) {
      const listing = existsSync(folder) ? readdirSync(folder).filter((name) => !name.endsWith(WRITING)).sort().join('/') : '';
      if (listings.has(folder) && listings.get(folder) !== listing) grown.set(ownerOf(folder), folder);
      listings.set(folder, listing);
    }
    return { files, grown };
  };
}

export function forgetFiles(moduleGraph, files) {
  for (const file of files) for (const module of moduleGraph.getModulesByFile(file) ?? []) moduleGraph.invalidateModule(module);
}

export function forgetOwned(moduleGraph, ownerOf, owner) {
  for (const [file, modules] of moduleGraph.fileToModulesMap) if (!file.startsWith('\0') && ownerOf(file) === owner) for (const module of modules) moduleGraph.invalidateModule(module);
}
