import { resolve } from 'node:path';
import { KEY_BITS, packUnit } from '../pipeline/export/unit.mjs';
import { flag, listOf, readCommand } from './cli.mjs';

const GAP_BOUND = 0.01;

const EXPORT_UNIT = {
  name: 'export unit',
  usage: `usage: studio export unit <character.glb> --out <file.glb> [--clips a,b,c] [--rate <keys a second>] [--max-texture <px>] [--rotation-bits <n>] [--translation-bits <n>] [--json]
  a skinned character with the clips named (default all) for a game to load: every key resampled at the rate, turns quantised to
  short integers and moves to fewer bits, geometry and keys meshopt-compressed (EXT_meshopt_compression, KHR_mesh_quantization),
  textures shrunk to the cap; then the size report, rig check, and each clip's largest pose gap against the source (clips distance's
  measure, frame by frame); exit 1 on a rig fault or a gap above ${GAP_BOUND} leg lengths`,
  flags: [
    flag('--out <file.glb>', 'where the packed file is written', { as: resolve }),
    flag('--clips <a,b,c>', 'the clips kept, by name (default all)', { as: listOf }),
    flag('--rate <n>', 'keys a second (default 30, the skeleton\'s; rig check expects it)', { as: Number }),
    flag('--max-texture <px>', 'the longest side a texture keeps (default 1024)', { as: Number }),
    flag('--rotation-bits <n>', `bits of each turn's part, 4 to 16 (default ${KEY_BITS.rotation})`, { as: Number }),
    flag('--translation-bits <n>', `bits of each move's mantissa, 1 to 24 (default ${KEY_BITS.translation})`, { as: Number }),
    flag('--json', 'prints the report as JSON'),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('give one character glb');
    if (!options.out) throw new Error('needs --out');
    return options;
  },
};

const options = readCommand(EXPORT_UNIT);
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
try {
  const report = await packUnit(resolve(options.args[0]), { clips: options.clips, rate: options.rate, maxTexture: options.maxTexture, keyBits: { rotation: options.rotationBits ?? KEY_BITS.rotation, translation: options.translationBits ?? KEY_BITS.translation }, out: options.out });
  const worst = Math.max(...report.clips.map((clip) => clip.gap));
  if (options.json) console.log(JSON.stringify(report, null, 1));
  else {
    const { before, after, geometry, animation, textures, json } = report.bytes;
    console.log(`export unit: ${kb(before)} -> ${kb(after)} (geometry and skin ${kb(geometry)}, clips ${kb(animation)}, textures ${kb(textures)}, glTF text ${kb(json)}), ${report.clips.length} clips; rig check: ${report.faults.length ? `${report.faults.length} faults` : 'ok'}`);
    for (const fault of report.faults) console.log(`  ${fault}`);
    for (const clip of report.clips) console.log(`  ${clip.clip}: ${clip.frames[1]} frames, largest pose gap ${(clip.gap * 100).toFixed(2)} hundredths of a leg`);
  }
  process.exit(report.faults.length || worst > GAP_BOUND ? 1 : 0);
} catch (error) {
  console.error(`export unit: ${error.message}`);
  process.exit(1);
}
