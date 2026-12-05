import { pathToFileURL } from 'node:url';
import { PROJECT, inProject } from '../../config.mjs';

async function kindsOf(paths) {
  if (!paths.props) return [];
  try {
    return (await import(pathToFileURL(paths.props).href)).kinds();
  } catch (error) {
    throw new Error(`the prop source ${inProject(paths, paths.props)} does not load in Node: ${error.message}`);
  }
}

export const CODE_KINDS = await kindsOf(PROJECT);
export const codeKindOf = (id) => CODE_KINDS.find((kind) => kind.id === id) ?? null;
