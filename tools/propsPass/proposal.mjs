const SIZE = 15;
const SMALLEST = 6;
const MIXED = 'mixed';

const topOf = (family) => family.split('/')[0];
const kindOf = (family) => family.split('/').slice(0, topOf(family) === 'nature' ? 2 : 1).join('/');
const stemOf = (id) => id.replace(/_[A-Z]$/, '');
const most = (props) => Math.max(...props.map((p) => p.copies));
const copiesOf = (props) => props.reduce((sum, p) => sum + p.copies, 0);

function grouped(list, key) {
  const groups = new Map();
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

function unitsOf(props) {
  return grouped(props, (p) => `${p.family}|${stemOf(p.id)}`).map((props) => ({ family: props[0].family, props })).sort((a, b) => copiesOf(b.props) - copiesOf(a.props));
}

function packed(props) {
  const families = grouped(props, (p) => p.family).sort((a, b) => most(b) - most(a));
  const units = families.flatMap(unitsOf);
  const batches = [];
  let open = [];
  for (const unit of units) {
    if (open.length && open.length + unit.props.length > SIZE) {
      batches.push(open);
      open = [];
    }
    open.push(...unit.props);
  }
  if (open.length) batches.push(open);
  return batches;
}

export function proposeBatches(props) {
  const batches = grouped(props, (p) => kindOf(p.family)).flatMap(packed);
  const kept = batches.filter((batch) => batch.length >= SMALLEST), small = batches.filter((batch) => batch.length < SMALLEST).sort((a, b) => most(b) - most(a));
  const mixed = [];
  for (const batch of small) {
    const last = mixed.at(-1);
    if (last && last.length + batch.length <= SIZE) last.push(...batch);
    else mixed.push([...batch]);
  }
  const named = (batch, isMixed) => ({ props: batch, families: [...new Set(batch.map((p) => (isMixed ? topOf(p.family) : p.family)))], mixed: isMixed });
  return [...kept.map((batch) => named(batch, false)), ...mixed.map((batch) => named(batch, true))]
    .sort((a, b) => a.mixed - b.mixed || most(b.props) - most(a.props))
    .map((batch, k) => ({ number: k + 1, families: batch.mixed ? [MIXED, ...batch.families] : batch.families, copies: copiesOf(batch.props), props: batch.props.map((p) => p.id) }));
}
