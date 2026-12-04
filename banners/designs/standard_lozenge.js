export default {
  label: 'Standard: green, a gold lozenge in a ring',
  kind: 'standard',
  cloth: { colour: '#1f5a3c', shape: 'square', folds: 3, depth: 0.03, seed: 24, width: 0.3, drop: 0.46 },
  border: { colour: 'gold', width: 0.03, line: { inset: 0.06, width: 0.01 } },
  emblem: [
    { shape: 'ring', inner: 0.86, scale: 0.3, at: [0, 0.4] },
    { shape: 'lozenge', wide: 0.6, scale: 0.22, at: [0, 0.4] },
  ],
  fringe: { length: 0.07 },
  pole: { finial: 'spear' },
  rod: { finial: 'ball', over: 0.06 },
};
