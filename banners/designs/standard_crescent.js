export default {
  label: 'Standard: violet, a gold crescent and star, dagged foot',
  kind: 'standard',
  cloth: { colour: '#4a2a78', shape: 'dags', dags: 3, tail: 0.1, folds: 3, depth: 0.03, seed: 25, width: 0.3, drop: 0.48 },
  border: { colour: 'gold', width: 0.03 },
  emblem: [
    { shape: 'crescent', scale: 0.26, at: [0, 0.38], opens: 0 },
    { shape: 'star', points: 5, inner: 0.4, scale: 0.08, at: [0, 0.31] },
  ],
  tassels: { along: 'tips', length: 0.1 },
  pole: { finial: 'spear' },
  rod: { finial: 'ball', over: 0.06 },
};
