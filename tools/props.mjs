import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT, inProject } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { buildCatalogue } from '../engine/catalogue/index.js';
import { catalogueAt } from '../engine/catalogue/files.mjs';
import { CODE_KINDS } from '../engine/catalogue/source.mjs';
import { writeVariant } from '../engine/catalogue/variant.mjs';
import { sceneNodesOnDisk } from '../engine/scene/disk.mjs';
import { assetTags } from '../pages/props/tree.js';
import { PROPOSALS, proposalsListing } from '../pages/props/routes.mjs';

const VERBS = ['list', 'proposals', 'accept', 'drop', 'variant'];
const pairs = (list = []) => Object.fromEntries(list.map((text) => {
  const at = text.indexOf('=');
  if (at < 1) throw new Error(`${text} is not <part>=<value>`);
  return [text.slice(0, at), text.slice(at + 1)];
}));

const command = {
  name: 'props',
  usage: `usage: studio props list [--tag <word>]     every asset of the props page with its family and tags, as the page's chips filter them
       studio props proposals               every proposal: <content>/${PROPOSALS}/<ID>.glb, and the prop source's own
       studio props accept <ID>             the proposal's GLB replaces <content>/assets/<ID>.glb
       studio props drop <ID>               the proposal's GLB is deleted
       studio props variant <NEW_ID> --of <ID> [--swap <part>=<ID>/<part>]... [--colour <part>=#rrggbb]...
                                            a variant record: the model of --of with parts swapped and recoloured`,
  flags: [
    flag('--tag <word>', 'only the assets with this family (its first word) or tag'),
    flag('--of <ID>', 'the modelled asset a variant starts from'),
    flag('--swap <part>=<ID>/<part>', 'a part (material or node name) swapped for a part of another asset, repeatable', { many: true }),
    flag('--colour <part>=#rrggbb', 'a part recoloured, repeatable', { many: true }),
  ],
  notes: 'A code proposal is the prop source\'s: the page shows it beside the current asset, and the project accepts or drops it in its own files.',
  check(options) {
    const [verb, ...ids] = options.args;
    if (!VERBS.includes(verb)) throw new Error(`takes ${VERBS.join(', ')}`);
    if (['accept', 'drop', 'variant'].includes(verb) && ids.length !== 1) throw new Error(`${verb} takes one id`);
    if (verb === 'variant' && !options.of) throw new Error('variant needs --of <ID>');
    return { ...options, verb, id: ids[0] };
  },
};

const options = readCommand(command);
const content = PROJECT.content;

async function codeProposals() {
  if (!PROJECT.props) return [];
  const source = await import(pathToFileURL(PROJECT.props).href);
  if (!source.proposals) return [];
  try {
    return (await source.proposals()).map((one) => `${CODE_KINDS.find((kind) => kind.kind === one.kind)?.id ?? `(no kind ${one.kind})`}  ${one.file}${one.error ? `  DOES NOT LOAD: ${one.error}` : ''}  (prop source)`);
  } catch (error) {
    return [`the prop source lists its proposals only in the page (${error.message.split('\n')[0]})`];
  }
}

if (options.verb === 'list') {
  const catalogue = catalogueAt(content);
  const assets = buildCatalogue(sceneNodesOnDisk(), catalogue, { kinds: CODE_KINDS });
  const proposed = proposalsListing(PROJECT);
  const tagsOf = (asset) => [...assetTags(asset, catalogue.get(asset.id), existsSync(join(content, 'assets', `${asset.id}.glb`)) || Boolean(catalogue.get(asset.id)?.variant)), ...(proposed[asset.id] ? ['proposal'] : [])];
  const shown = assets.filter((asset) => !options.tag || asset.family.split('/')[0] === options.tag || tagsOf(asset).includes(options.tag));
  for (const asset of shown) console.log(`${asset.id}  ${asset.family}  ${tagsOf(asset).join(', ')}`);
  console.log(`${shown.length} of ${assets.length} assets`);
} else if (options.verb === 'proposals') {
  const lines = [...Object.entries(proposalsListing(PROJECT)).map(([id, { file, modified }]) => `${id}  ${file}  ${modified.slice(0, 16).replace('T', ' ')}`), ...(await codeProposals())];
  console.log(lines.length ? lines.join('\n') : 'no proposal');
} else if (options.verb === 'variant') {
  console.log(`${options.id}  ${writeVariant(content, options.id, { of: options.of, swap: pairs(options.swap), colour: pairs(options.colour) })}: the props page and the scenes draw it from ${options.of}'s model`);
} else {
  const file = join(content, PROPOSALS, `${options.id}.glb`);
  if (!existsSync(file)) {
    console.error(`props: no proposal ${inProject(PROJECT, file)}`);
    process.exit(1);
  }
  if (options.verb === 'drop') {
    rmSync(file);
    console.log(`${options.id}  proposal dropped`);
  } else {
    renameSync(file, join(content, 'assets', `${options.id}.glb`));
    console.log(`${options.id}  the proposal is now ${inProject(PROJECT, join(content, 'assets', `${options.id}.glb`))}; check its size with studio prop-shot ${options.id}`);
  }
}
