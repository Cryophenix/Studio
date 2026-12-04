import { readFileSync } from 'node:fs';
import { grow } from './grow.js';
import { tintFor } from './look.js';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const recipes = read('./recipes.json'), looks = read('./looks.json');

export function grownCrystal(name, seed, tintName) {
  const base = recipes[name];
  if (!base) throw new Error(`no crystal recipe ${name}: one of ${Object.keys(recipes).join(', ')}`);
  return grow({ ...base, name, tint: tintFor(looks, tintName || base.tint) }, seed);
}
