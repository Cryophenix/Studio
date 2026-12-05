import { basename, extname, resolve } from 'node:path';
import { flag, numberAs, readCommand } from './cli.mjs';
import { picturesSheet, readPng, writePng } from './png.mjs';

const SHEET_WIDTH = 1600;

const SHEET = {
  name: 'sheet',
  usage: `usage: studio sheet <out.png> <picture.png>... [flags]
  one contact sheet of pictures already taken, in the order given, each fitted into one cell size`,
  flags: [
    flag('--cols <n>', 'pictures per row (default: all on one row up to 4, then 4)', { as: numberAs('takes a whole number from 1', (n) => Number.isInteger(n) && n > 0) }),
    flag('--labels', 'writes each file name (without .png) on its picture'),
    flag('--width <pixels>', `pixels of one cell (default: the sheet ${SHEET_WIDTH} px wide, never wider than the widest picture)`, { as: numberAs('takes whole pixels from 32', (n) => Number.isInteger(n) && n >= 32) }),
  ],
  check: (options) => {
    if (options.args.length < 2 || !options.args[0].endsWith('.png')) throw new Error('give the sheet to write (.png), then the pictures');
    return options;
  },
};

const options = readCommand(SHEET);
const [out, ...files] = options.args.map((file) => resolve(file));
try {
  const images = files.map(readPng), columns = options.cols ?? Math.min(4, images.length);
  const width = options.width ?? Math.min(Math.max(...images.map((image) => image.width)), Math.floor(SHEET_WIDTH / columns));
  writePng(out, picturesSheet(images, { columns, width, labels: options.labels ? files.map((file) => basename(file, extname(file))) : null }));
  console.log(`sheet ${out} (${images.length} pictures, ${columns} a row)`);
} catch (error) {
  console.error(`sheet: ${error.message}`);
  process.exit(1);
}
