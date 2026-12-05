import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PROJECT, studioCommand } from '../config.mjs';
import { flag, listOf, numberAs, parseCommand, readCommand } from './cli.mjs';
import { codeKindOf } from '../engine/catalogue/source.mjs';
import { readJson, wholeFile } from './files.mjs';
import { writeAtomic, writeJsonAtomic } from './atomic.mjs';
import { readPicture } from './lighten.mjs';
import { assetAt } from '../engine/catalogue/files.mjs';
import { adjacency, bounds, faces, modelMesh } from './regions/mesh.mjs';
import { foreground, matchView, samplesOf } from './regions/seen.mjs';
import { dataCost, edgeWeights, partsOf, pinned, smoothestLabels, sureSamples } from './regions/parts.mjs';
import { materialsSeen } from './regions/names.mjs';
import { colourHex, isChosen, merged, renamed, renumbered, splitByColours, splitPart } from './regions/edit.mjs';
import { checkSheet } from './regions/sheet.mjs';
import { REGION_WORDS, WORDS, regionLabels } from '../engine/models/regionWords.js';

const LIFT = 1.15;
const DESIGN = PROJECT.content;
const SHOTS = PROJECT.shots;

const REGIONS = {
  name: 'regions',
  usage: `usage: studio regions <id>... [--again]   cut each model into parts, one material each, and draw its check sheet
       studio regions <id>... --show         draw the check sheets again and print the parts
       studio regions <id> --name <part>=<material>[,...]
       studio regions <id> --merge <part>,<part>[,...]
       studio regions <id> --split <part> --plane <where> [--as <material>] | --colours <material>,... | --crease <degrees> | --pieces
       studio regions <id> --undo            takes the last cut or correction back; again for the one before
       studio regions --batch <file> [--dry-run]
  A Tripo model is shape only: this cuts it and gives each part a shared material. The cut follows the model's creases and seams;
  the concept image only says which material each side of a seam is. Read the sheet <out>/shots/regions-<id>.png: the concept,
  how the model fits it (blue: model only, red: image only), the parts as the concept shows them, then the model drawn by material from
  above, front, right, back, left and under, each part numbered. Correct until no material spills onto its neighbour.
  Part numbers change after every correction: read them again from the printed list. The model's axes, 0 to 1 across it:
  x left to right, y bottom to top, z back to front (the front view looks along -z).
  A batch file holds one operation a line, the words that follow "studio regions" (a cut or one correction of one model), for one
  or many models: every line is checked first, then they run in order without drawing, stopping at the first that fails; the
  last line printed is the command that draws the check sheets.`,
  flags: [
    flag('--again', 'cuts a model that already has its regions again; parts corrected by hand keep their triangles and material'),
    flag('--textured', 'also cuts a model that has a texture (it is then drawn by its regions, not its texture)'),
    flag('--show', 'draws the check sheet and prints the parts, changes nothing'),
    flag('--name <list>', `gives parts a material: 3=gilt, or every part of one material at once: wood=gilt; an own colour after a colon: 5=cloth:#223f76 (materials: ${WORDS.join(' ')})`, { as: listOf }),
    flag('--merge <list>', 'makes several parts one, with the material of the first: 3,7,9; a material makes all its parts one: gilt', { as: listOf }),
    flag('--split <part>', 'cuts one part in pieces, with --plane, --colours, --crease or --pieces; the pieces keep its material unless --as or --colours names them', { as: numberAs('takes a part number', Number.isInteger) }),
    flag('--plane <where>', 'with --split: the piece beyond a plane, y>0.4 (above 40% of the height), or inside a slab, x=0.2:0.3, or where several hold, "x<0.1&z>0.8"; quote it. The cut follows the strongest crease near each plane'),
    flag('--as <material>', 'with --plane: the material of the piece beyond the plane or inside the slab', { as: (text) => { if (!WORDS.includes(text)) throw new Error(`takes one of ${WORDS.join(', ')}`); return text; } }),
    flag('--band <share>', 'with --plane: how far from a plane the cut may move to follow a crease, a share of the model size', { as: numberAs('takes a share from 0 to 0.5', (n) => n >= 0 && n <= 0.5), default: 0.04 }),
    flag('--colours <list>', 'with --split: shares the part between these materials, each where the concept shows its colour, along the creases: wood,iron (only where the colours differ in hue, not in shading)', { as: listOf }),
    flag('--crease <degrees>', 'with --split: cuts the part at every edge sharper than this angle (try 30, lower gives more pieces)', { as: numberAs('takes degrees', (n) => n > 0 && n < 180) }),
    flag('--pieces', 'with --split: cuts the part into the pieces that do not touch each other'),
    flag('--undo', 'puts the regions back as they were before the last cut or correction'),
    flag('--batch <file>', 'runs the operations of a file, one a line, in order', { as: (file) => resolve(file) }),
    flag('--dry-run', 'with --batch: prints what each operation would make and writes nothing'),
  ],
  notes: `writes <content>/regions/<id>.json (corrections stay in it and survive --again) and <out>/shots/regions-<id>.png
examples: studio regions CHAIR_BENTWOOD --name 4=wood,5=cloth          studio regions CHAIR_BENTWOOD --merge wood
          studio regions CRATE_WOOD --split 0 --plane "x=0.23:0.30" --as iron --band 0.01
          studio regions LAMP_STREET --split 0 --plane "y<0.12" --as iron     studio regions CRATE_WOOD --split 0 --crease 35`,
  check: (options) => {
    const edits = ['name', 'merge', 'split', 'undo'].filter((key) => options[key] !== undefined);
    if (options.batch) {
      if (options.args.length || edits.length || options.show) throw new Error('--batch takes its operations from the file only');
      return options;
    }
    if (options.dryRun) throw new Error('--dry-run goes with --batch');
    if (!options.args.length) throw new Error('give an asset id');
    if (edits.length > 1) throw new Error('one correction at a time: part numbers change after each');
    if (edits.length && options.args.length > 1) throw new Error('a correction takes one asset id');
    if (options.split !== undefined && [options.plane, options.crease, options.pieces, options.colours].filter((v) => v !== undefined).length !== 1) throw new Error('--split takes one of --plane, --crease, --pieces or --colours');
    return options;
  },
};

const designPath = (inside) => [join(DESIGN, inside), join(PROJECT.mainContent, inside)].find(wholeFile) ?? null;
const regionsFile = (id) => join(DESIGN, 'regions', `${id}.json`);
const sheetFile = (id) => join(SHOTS, `regions-${id}.png`);
const undoFolder = (id) => join(SHOTS, 'regions-undo', id);
const keyOf = ({ material, colour }) => `${material}|${REGION_WORDS[material]?.own ? colour : ''}`;

function modelOf(id) {
  const asset = assetAt(DESIGN, id);
  if (!asset?.modelled) throw new Error(`${id} has no model in catalogue/${id}.json`);
  const modelPath = designPath(join('assets', `${id}.glb`));
  if (!modelPath) throw new Error(`assets/${id}.glb is neither in this content folder nor in the main checkout's`);
  const mesh = modelMesh(readFileSync(modelPath)), face = faces(mesh.position, mesh.triangles);
  return { asset, mesh, face, links: adjacency(mesh.position, mesh.triangles, face) };
}

async function conceptOf(asset, mesh) {
  const conceptPath = asset.concept?.image && designPath(asset.concept.image);
  if (!conceptPath) throw new Error(`${asset.id} has no concept image to name its parts from`);
  const image = await readPicture(conceptPath), { outline, solid } = foreground(image);
  const { camera, iou, mirroredIou } = matchView(mesh.position, mesh.triangles, image, outline);
  return { image, outline, solid, camera, fit: iou, mirrored: mirroredIou };
}

function partBoxes(position, triangles, part, count) {
  const { low, high } = bounds(position), boxes = Array.from({ length: count }, () => [[1, 1, 1], [0, 0, 0]]);
  part.forEach((k, t) => {
    for (let c = 0; c < 3; c++) {
      const v = triangles[3 * t + c] * 3;
      for (let a = 0; a < 3; a++) {
        const f = (position[v + a] - low[a]) / Math.max(high[a] - low[a], 1e-9);
        boxes[k][0][a] = Math.min(boxes[k][0][a], f);
        boxes[k][1][a] = Math.max(boxes[k][1][a], f);
      }
    }
  });
  return boxes.map(([from, to]) => 'xyz'.split('').map((axis, a) => `${axis}${from[a].toFixed(2)}:${to[a].toFixed(2)}`).join(' '));
}

function touching(part, regions, links) {
  const pairs = new Set();
  for (const { s, t } of links) {
    const [a, b] = [part[s], part[t]].sort((x, y) => x - y);
    if (a !== b && keyOf(regions[a]) === keyOf(regions[b])) pairs.add(`${a},${b}`);
  }
  return [...pairs];
}

const undoSteps = (id) => (existsSync(undoFolder(id)) ? readdirSync(undoFolder(id)).sort().map((step) => join(undoFolder(id), step)) : []);

const onDisk = {
  read: (id) => (existsSync(regionsFile(id)) ? readJson(regionsFile(id)) : null),
  write(id, data) {
    if (existsSync(regionsFile(id))) {
      mkdirSync(undoFolder(id), { recursive: true });
      copyFileSync(regionsFile(id), join(undoFolder(id), `${String(readdirSync(undoFolder(id)).length).padStart(4, '0')}.json`));
    }
    mkdirSync(join(DESIGN, 'regions'), { recursive: true });
    writeJsonAtomic(regionsFile(id), data);
  },
  undo(id) {
    const last = undoSteps(id).at(-1);
    if (!last) throw new Error('nothing to take back');
    writeAtomic(regionsFile(id), readFileSync(last));
    rmSync(last);
  },
};

function inMemory() {
  const held = new Map();
  const of = (id) => {
    if (!held.has(id)) held.set(id, { now: onDisk.read(id), back: undoSteps(id).map((file) => () => readJson(file)) });
    return held.get(id);
  };
  return {
    read: (id) => of(id).now,
    write(id, data) {
      const one = of(id), was = one.now;
      if (was) one.back.push(() => was);
      one.now = data;
    },
    undo(id) {
      const one = of(id), step = one.back.pop();
      if (!step) throw new Error('nothing to take back');
      one.now = step();
    },
  };
}

const session = { store: onDisk, draw: true };

async function undone(id) {
  session.store.undo(id);
  return corrected(id, { show: true });
}

function written(id, { mesh, links }, concept, part, regions) {
  session.store.write(id, {
    model: { print: mesh.print, triangles: mesh.count },
    concept: { image: concept.image.path, yaw: concept.camera.yaw, pitch: concept.camera.pitch, fit: Number(concept.fit.toFixed(3)) },
    regions,
    triangles: Buffer.from(part).toString('base64'),
  });
  return shown(id, { mesh, links }, concept, part, regions);
}

function shown(id, { mesh, links }, concept, part, regions) {
  const boxes = partBoxes(mesh.position, mesh.triangles, part, regions.length);
  const rows = regions.map((r, k) => `${String(k).padStart(2)} ${r.material.padEnd(7)} ${r.colour ?? 'unseen '} ${(r.share * 100).toFixed(1).padStart(4)} ${boxes[k]}${r.seen ? '' : ' unseen'}${isChosen(r) ? ' chosen' : ''}`);
  const pairs = touching(part, regions, links);
  const head = [
    `${id}: ${regions.length} parts, ${mesh.count} triangles, concept fits ${(concept.fit * 100).toFixed(0)} at yaw ${concept.camera.yaw} pitch ${concept.camera.pitch}`,
    ...(pairs.length ? [`touching with one material: ${pairs.join('  ')} (--merge)`] : []),
    'part material colour share-of-surface box-in-the-model',
  ];
  const picture = session.draw ? `, ${checkSheet(sheetFile(id), mesh, part, regions, concept, { head, rows })}` : '';
  return [...head, ...rows.map((row) => row.replace(/ (\d+\.\d)/, ' $1%')), `regions/${id}.json${session.store === onDisk ? '' : ' (not written)'}${picture}`].join('\n');
}

async function cut(id, { again, textured }) {
  const model = modelOf(id), { asset, mesh, face, links } = model;
  if (asset?.painted) return `${id}: is painted (look "painted", or people and animals): drawn with its own texture, it takes no region file`;
  if (mesh.textured && !textured) return `${id}: has a texture and keeps it (--textured cuts it anyway)`;
  const before = session.store.read(id);
  if (before?.model?.print === mesh.print && !again) return `${id}: already cut (${before.regions.length} regions; --again cuts it again)`;
  const concept = await conceptOf(asset, mesh);
  concept.image.path = asset.concept.image;
  const count = mesh.count, { low, high } = bounds(mesh.position);
  const heightOf = (t) => (face.centre[3 * t + 1] - low[1]) / Math.max(high[1] - low[1], 1e-9);
  const samples = samplesOf(mesh.position, mesh.triangles, concept.image, concept.solid, concept.camera, face.normal);
  const seen = materialsSeen(samples, asset, heightOf);
  const labels = seen.labels.map((label) => ({ material: label.material, colour: colourHex(label.colour, LIFT), share: label.share }));
  const pins = new Int32Array(count).fill(-1), wasPart = new Int32Array(count).fill(-1);
  if (before?.model?.print === mesh.print) {
    const old = regionLabels(before.triangles);
    old.forEach((k, t) => {
      const region = before.regions[k];
      if (!region || !isChosen(region)) return;
      let at = labels.findIndex((label) => keyOf(label) === keyOf(region));
      if (at < 0) at = labels.push({ material: region.material, colour: region.colour, guess: region.guess }) - 1;
      pins[t] = at;
      wasPart[t] = k;
    });
  }
  const sure = sureSamples(samples, seen.sampleLabel), { cost, seen: seenWeight } = dataCost(count, labels.length, samples, seen.sampleLabel, sure);
  pinned(cost, count, labels.length, pins);
  const label = smoothestLabels(count, labels.length, links, edgeWeights(links, concept.camera.scale), cost);
  const held = Uint8Array.from(pins, (pin) => (pin >= 0 ? 1 : 0));
  const { part, labelOfPart, share } = partsOf(label, links, face.area, held);
  const chosenPart = labelOfPart.map(() => false), seenPart = labelOfPart.map(() => false);
  part.forEach((k, t) => {
    if (held[t]) chosenPart[k] = true;
    if (seenWeight[t] > 0) seenPart[k] = true;
  });
  const regions = labelOfPart.map((l, k) => ({
    material: labels[l].material,
    guess: labels[l].guess ?? labels[l].material,
    colour: labels[l].colour,
    share: Number(share[k].toFixed(4)),
    seen: seenPart[k],
    ...(chosenPart[k] && { chosen: true }),
  }));
  const keptAs = new Map(), into = labelOfPart.map((_, k) => k);
  part.forEach((k, t) => {
    if (wasPart[t] < 0) return;
    if (!keptAs.has(wasPart[t])) keptAs.set(wasPart[t], k);
    into[k] = keptAs.get(wasPart[t]);
  });
  const whole = renumbered(Uint8Array.from(part, (k) => into[k]), regions, face.area);
  return written(id, model, concept, whole.part, whole.regions);
}

async function corrected(id, options) {
  const model = modelOf(id), { asset, mesh, face, links } = model, before = session.store.read(id);
  if (!before) throw new Error(`no regions/${id}.json: studio regions ${id}`);
  if (before.model?.print !== mesh.print) throw new Error(`regions/${id}.json was cut from another model: studio regions ${id} --again`);
  const concept = await conceptOf(asset, mesh);
  concept.image.path = before.concept?.image ?? asset.concept.image;
  let part = Uint8Array.from(regionLabels(before.triangles)), regions = before.regions, note = '';
  if (options.show) return shown(id, model, concept, part, regions);
  if (options.name) regions = renamed(regions, options.name);
  if (options.merge) ({ part, regions } = merged(part, regions, options.merge));
  if (options.split !== undefined) {
    const how = { part: options.split, plane: options.plane, as: options.as, band: options.band, crease: options.crease, colours: options.colours };
    const split = options.colours
      ? splitByColours(part, regions, how, samplesOf(mesh.position, mesh.triangles, concept.image, concept.solid, concept.camera, face.normal), links, face, concept.camera.scale, LIFT)
      : splitPart(part, regions, mesh, face, links, how);
    ({ part, regions } = split);
    note = `part ${options.split} cut into ${split.pieces} pieces\n`;
  }
  ({ part, regions } = renumbered(part, regions, face.area));
  return note + written(id, model, concept, part, regions);
}

function operation(id, options) {
  if (options.undo) return undone(id);
  if (options.show || options.name || options.merge || options.split !== undefined) return corrected(id, options);
  return cut(id, options);
}

const wordsOf = (line) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3]);

function batchOf(file) {
  if (!existsSync(file)) throw new Error(`no batch file ${file}`);
  const steps = readFileSync(file, 'utf8').split(/\r?\n/).map((text, n) => ({ line: n + 1, text: text.trim() })).filter(({ text }) => text);
  if (!steps.length) throw new Error(`${file} holds no operation`);
  return steps.map((step) => {
    const said = (words) => new Error(`line ${step.line} (${step.text}): ${words}`);
    let options;
    try {
      options = parseCommand(REGIONS, wordsOf(step.text));
    } catch (error) {
      throw said(error.message);
    }
    if (options.batch || options.dryRun) throw said('--batch and --dry-run are not operations');
    return { ...step, options };
  });
}

async function batch(file, dryRun) {
  const steps = batchOf(file), models = [];
  session.draw = false;
  if (dryRun) session.store = inMemory();
  let done = 0;
  for (const { line, text, options } of steps) {
    for (const id of options.args) {
      console.log(`line ${line}: regions ${text}${dryRun ? ' (dry run)' : ''}`);
      try {
        console.log(await operation(id, options));
      } catch (error) {
        const kept = dryRun ? 'nothing was written' : `${done} operations before it stay applied (--undo takes each back)`;
        throw new Error(`stopped at line ${line} (regions ${text}): ${id}: ${error.message}; ${kept}`);
      }
      if (!models.includes(id)) models.push(id);
    }
    done++;
  }
  console.log(dryRun ? `${steps.length} operations on ${models.length} models would run; nothing written` : `${steps.length} operations on ${models.length} models applied`);
  console.log(`check sheet: ${studioCommand(`regions ${models.join(' ')} --show`)}`);
}

const options = readCommand(REGIONS);
if (options.batch) {
  try {
    await batch(options.batch, options.dryRun);
  } catch (error) {
    console.error(`regions: ${error.message}`);
    process.exit(1);
  }
  process.exit(0);
}
let failed = 0;
for (const id of options.args) {
  if (codeKindOf(id)) {
    console.log(`regions: ${id} skipped: it is built in code by the prop source, which gives its own materials`);
    continue;
  }
  try {
    console.log(await operation(id, options));
  } catch (error) {
    failed++;
    console.error(`regions: ${id}: ${error.message}`);
  }
}
if (failed) process.exit(1);
