import { UNIT, Z0, rgb } from '../../pipeline/bake/mesh.js';
import { PALETTES } from '../shared/look.js';
import { bakeAlone } from './bake.js';

export const SCALE_FIGURES = [
  { name: 'person', height: 1.7, radius: 0.25, head: 0.24, robe: 'blue' },
  { name: 'giant', height: 4, radius: 0.6, head: 0.5, robe: 'slate' },
];
const GAP = 0.8;
const SKIN = '#d8b89a';

const robe = (id) => rgb(PALETTES.robe.find((o) => o.id === id).c);

function bakeFigures(figures, { crowd }) {
  let z = 0;
  for (const f of figures) {
    z += f.radius;
    const body = f.height - f.head;
    crowd.shape(UNIT.capsule, 0, z, Z0 + body / 2, 0, f.radius * 2, body / 2, f.radius * 2, robe(f.robe));
    crowd.shape(UNIT.bead, 0, z, Z0 + f.height - f.head / 2, 0, f.head * 0.9, f.head, f.head * 0.9, rgb(SKIN));
    z += f.radius + GAP;
  }
}

export const scaleFigures = () => bakeAlone(bakeFigures, SCALE_FIGURES);
