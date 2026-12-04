import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, listOf, need, numberAs, oneOf, readCommand } from './cli.mjs';
import { contentFolder, failing, runPython } from '../intake/pbr/run.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'intake', 'pbr', 'pbr.py');
const MODULES = ['numpy', 'scipy', 'PIL'];
const NAME = /^[a-z0-9][a-z0-9_]*$/;
const positive = numberAs('takes a number above 0', (n) => n > 0);
const share = numberAs('takes a number from 0 to 1', (n) => n >= 0 && n <= 1);
const toneFlags = [
  flag('--contrast <k>', 'how much of the source picture\'s light and dark is kept', { default: '1', as: numberAs('takes a number') }),
  flag('--saturation <k>', 'how much of the source picture\'s own colour variation is kept', { default: '1', as: numberAs('takes a number') }),
];
const sizeFlag = flag('--size <px>', 'the side of the written maps', { default: '1024', as: positive });
const tileFlag = flag('--tile <m>', 'metres one repeat of the texture covers, written in the json', { as: positive });

const named = (count) => (options) => {
  if (options.args.length !== count) throw new Error(count ? `give ${count === 1 ? 'a material name' : 'a material name and a folder'}` : 'takes no names');
  if (count && !NAME.test(options.args[0])) throw new Error('a material name is lower-case words joined by _');
  return options;
};

const axesOf = (text) => listOf(text).map((axis) => need('xy'.indexOf(axis), (at) => at >= 0, 'takes x, y or x,y'));

function hexMean(text) {
  if (!/^#?[0-9a-f]{6}$/i.test(text)) throw new Error('takes a colour as #rrggbb');
  const value = text.replace('#', '');
  return [0, 2, 4].map((at) => {
    const c = parseInt(value.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

const SUBS = {
  build: {
    help: 'normal and occlusion-roughness maps derived from a material\'s colour picture',
    command: {
      name: 'pbr build',
      usage: `usage: studio pbr build <name> [flags]
  reads <content>/materials/<name>.png and writes <name>_normal.png, <name>_orm.png and the maps' names in <name>.json`,
      flags: [
        flag('--joints <kind>', 'courses: dark rows and columns are joints (ashlar, brick); darker: every dark area is a joint (setts, cobbles); flat: no normal map', { default: 'courses', as: oneOf('courses', 'darker', 'flat') }),
        flag('--strength <k>', 'how deep the joints read in the normal map', { default: '6', as: positive }),
        flag('--rough <r>', 'the roughness of the faces between joints', { default: '0.45', as: share }),
        flag('--size <px>', 'the side of the written maps, else the colour picture\'s', { as: positive }),
        tileFlag,
      ],
      check: named(1),
    },
    job: async ({ args: [name], joints, strength, rough, size, tile }) => {
      const materials = await contentFolder('materials');
      if (!existsSync(join(materials, `${name}.png`))) throw new Error(`no colour picture ${join(materials, `${name}.png`)}`);
      return { job: 'derive', materials, name, joints, strength, rough, size, tile };
    },
  },
  set: {
    help: 'a downloaded CC0 set (Poly Haven or ambientCG) made into a material, tinted to its present colour',
    command: {
      name: 'pbr set',
      usage: `usage: studio pbr set <name> <downloaded folder> [flags]
  writes <content>/materials/<name>.png, _normal.png, _orm.png, copies the set into materials/source/<name>/ and records it in <name>.json;
  when <name>.png exists, the new colour picture takes its mean colour`,
      flags: [
        ...toneFlags,
        flag('--level <axes>', 'removes the normal map\'s median tilt along x, y or x,y', { as: axesOf }),
        flag('--relief <k>', 'scales the normal map\'s slopes', { default: '1', as: positive }),
        flag('--flip', 'turns the set upside down'),
        sizeFlag,
        tileFlag,
      ],
      check: named(2),
    },
    job: async ({ args: [name, folder], contrast, saturation, level, relief, flip, size, tile }) => {
      if (!existsSync(folder)) throw new Error(`no folder ${folder}`);
      return { job: 'set', materials: await contentFolder('materials'), name, folder: resolve(folder), contrast, saturation, level: level ?? [], relief, flip: Boolean(flip), size, tile };
    },
  },
  tint: {
    help: 'a material\'s colour picture moved to another mean colour, its pattern kept',
    command: {
      name: 'pbr tint',
      usage: `usage: studio pbr tint <name> (--colour <#rrggbb> | --like <picture>) [flags]
  rewrites <content>/materials/<name>.png with the mean colour asked and records the tint in <name>.json; its normal and orm maps stay`,
      flags: [
        flag('--colour <#rrggbb>', 'the mean colour wanted', { as: hexMean }),
        flag('--like <picture>', 'a picture whose mean colour is wanted', { as: resolve }),
        flag('--from <picture>', 'the picture to tint, else the material\'s own colour picture', { as: resolve }),
        ...toneFlags,
      ],
      check: (options) => {
        named(1)(options);
        if (Boolean(options.colour) === Boolean(options.like)) throw new Error('give --colour or --like');
        for (const file of [options.like, options.from].filter(Boolean)) if (!existsSync(file)) throw new Error(`no picture ${file}`);
        return options;
      },
    },
    job: async ({ args: [name], colour, like, from, contrast, saturation }) => {
      const materials = await contentFolder('materials');
      if (!from && !existsSync(join(materials, `${name}.png`))) throw new Error(`no colour picture ${join(materials, `${name}.png`)}`);
      return { job: 'tint', materials, name, mean: colour, like, from, contrast, saturation };
    },
  },
  audit: {
    help: 'every material of the content folder: missing maps, sizes, files no material names, painted light',
    command: {
      name: 'pbr audit',
      usage: `usage: studio pbr audit [flags]
  checks <content>/materials/: maps a json names that are missing, maps on disk a json does not name, sizes (square, power of two, one size per set),
  files named by no json, and the share of each colour picture outside the brightness of real materials (painted shadow or highlight); exit 1 on a problem`,
      flags: [flag('--most <px>', 'the largest side allowed', { default: '2048', as: positive }), flag('--json', 'prints the whole audit as JSON')],
      check: named(0),
    },
    job: async ({ most }) => ({ job: 'audit', materials: await contentFolder('materials'), most }),
  },
};

function printAudit({ materials }) {
  console.log(`${'material'.padEnd(28)} ${'colour'.padEnd(10)} ${'normal'.padEnd(10)} ${'orm'.padEnd(10)} albedo out`);
  for (const row of materials) {
    const size = (kind) => (row.sizes[kind] ? row.sizes[kind].join('x') : '-').padEnd(10);
    console.log(`${row.name.padEnd(28)} ${size('colour')} ${size('normal')} ${size('orm')} ${row.albedo_out === undefined ? '' : `${Math.round(100 * row.albedo_out)} %`}`);
  }
}

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio pbr <sub-verb> [arguments]; studio pbr <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

await failing('pbr', async () => {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || ['help', '--help', '-h'].includes(sub)) return console.log(usage());
  if (!SUBS[sub]) throw new Error(`no sub-verb ${sub}\n${usage()}`);
  const options = readCommand(SUBS[sub].command, rest);
  const job = await SUBS[sub].job(options);
  const answer = runPython(SCRIPT, job, MODULES);
  const root = process.env.STUDIO_PROJECT ?? process.cwd();
  if (sub !== 'audit') {
    for (const file of answer.wrote) console.log(`wrote ${relative(root, file)}`);
    return;
  }
  if (options.json) console.log(JSON.stringify(answer, null, 1));
  else {
    printAudit(answer);
    for (const problem of answer.problems) console.log(`problem: ${problem}`);
    console.log(answer.problems.length ? `${answer.materials.length} materials, ${answer.problems.length} problems` : `${answer.materials.length} materials, pbr audit: ok`);
  }
  if (answer.problems.length) process.exitCode = 1;
});
