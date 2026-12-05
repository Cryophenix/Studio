export default {
  content: 'sample',
  wiki: 'sample/wiki',
  props: 'sample/props.js',
  places: 'sample/places.js',
  effects: 'sample/effects',
  features: 'sample/features',
  profiles: 'sample/profiles',
  makers: 'sample/makers',
  pages: { sketch: { folder: 'sample/pages/sketch', group: 'Sample', title: 'Sketch', interface: '#panel', note: 'A tiny project page: a canvas drawing, for the tools that open a project page' } },
  bench: { folder: 'sample/bench', entry: 'intake/adventurer', springed: 'intake/adventurer' },
  posing: { moves: 'sample/moves' },
  forbid: ['/home/[A-Za-z0-9._-]+/', '/Users/[A-Za-z0-9._-]+/', '[A-Za-z]:[\\\\/]+Users[\\\\/]+[A-Za-z0-9._-]+', '/mnt/[a-z]/Users/[A-Za-z0-9._-]+'],
};
