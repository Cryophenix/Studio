export default {
  label: 'Hanging: deep red on cords, gold border, a white star in front and a gold sun behind',
  kind: 'hanging',
  mount: 'cords',
  cloth: { colour: '#8e1f24', shape: 'pointed', tail: 0.18, folds: 3, depth: 0.035, seed: 7 },
  border: { colour: 'gold', width: 0.04 },
  emblem: [{ shape: 'star', points: 5, inner: 0.42, scale: 0.32, at: [0, 0.4], colour: '#f2f0ea' }],
  back: {
    border: { colour: 'gold', width: 0.04 },
    emblem: [{ shape: 'sun', rays: 12, scale: 0.34, at: [0, 0.4], colour: 'gold' }],
  },
  tassels: { along: 'tips', length: 0.1 },
  rod: { finial: 'acorn', over: 0.05 },
};
