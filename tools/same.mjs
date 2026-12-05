import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, numberAs, readCommand } from './cli.mjs';
import { picturesSheet, readPng, writePng } from './png.mjs';

const SAME = {
  name: 'same',
  usage: `usage: studio same <a.png> <b.png> [flags]
  compares two pictures of one size pixel by pixel (the largest difference over red, green and blue)`,
  flags: [
    flag('--within <0..255>', 'the difference a pixel may have and still count as the same', { default: '0', as: numberAs('takes 0 to 255', (n) => n >= 0 && n <= 255) }),
    flag('--out <diff.png>', 'writes a picture of where they differ: the first picture greyed, the differing pixels red (brighter the more they differ)', { as: resolve }),
    flag('--sheet <out.png>', 'writes the two side by side, each labelled with its file name, and the picture of where they differ third when they are of one size', { as: resolve }),
  ],
  notes: 'exits 0 when no pixel differs by more than --within, 1 when one does, 2 when the pictures cannot be compared',
  failCode: 2,
  check: (options) => {
    if (options.args.length !== 2) throw new Error('give two pictures');
    return { ...options, files: options.args.map((file) => resolve(file)) };
  },
};

export function compare(a, b, within = 0) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`the pictures differ in size: ${a.width}x${a.height} and ${b.width}x${b.height}`);
  const count = a.width * a.height, differences = new Uint8Array(count);
  let beyond = 0, largest = 0, sum = 0;
  for (let p = 0; p < count; p++) {
    const i = p * 4;
    const d = Math.max(Math.abs(a.pixels[i] - b.pixels[i]), Math.abs(a.pixels[i + 1] - b.pixels[i + 1]), Math.abs(a.pixels[i + 2] - b.pixels[i + 2]));
    differences[p] = d;
    sum += d;
    if (d > largest) largest = d;
    if (d > within) beyond++;
  }
  return { pixels: count, beyond, share: beyond / count, largest, mean: sum / count, differences };
}

function differencePicture(a, { differences }, within) {
  const pixels = Buffer.alloc(a.pixels.length);
  for (let p = 0; p < differences.length; p++) {
    const i = p * 4, grey = Math.round((a.pixels[i] * 0.3 + a.pixels[i + 1] * 0.59 + a.pixels[i + 2] * 0.11) * 0.35);
    const d = differences[p];
    if (d > within) pixels.set([Math.min(255, 128 + d * 2), 0, 0, 255], i);
    else pixels.set([grey, grey, grey, 255], i);
  }
  return { width: a.width, height: a.height, pixels };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = readCommand(SAME);
  try {
    const [a, b] = options.files.map(readPng);
    const sameSize = a.width === b.width && a.height === b.height;
    if (options.sheet) {
      const result = sameSize ? compare(a, b, options.within) : null;
      writePng(options.sheet, picturesSheet([a, b, ...(result ? [differencePicture(a, result, options.within)] : [])], { labels: [...options.args.map((file) => basename(file)), 'where they differ'] }));
      console.log(`side by side: ${options.sheet}`);
      if (!sameSize) process.exit(2);
    }
    const result = compare(a, b, options.within);
    console.log(`${result.beyond} of ${result.pixels} pixels differ by more than ${options.within} (${(result.share * 100).toFixed(4)} %), largest ${result.largest}, mean ${result.mean.toFixed(4)}`);
    if (options.out) {
      writePng(options.out, differencePicture(a, result, options.within));
      console.log(`where they differ: ${options.out}`);
    }
    process.exit(result.beyond ? 1 : 0);
  } catch (error) {
    console.error(`same: ${error.message}`);
    process.exit(2);
  }
}
