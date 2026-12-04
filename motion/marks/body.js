import { cross, distance, flat, length, sub, unit } from './maths.js';

const SIDES = ['Left', 'Right'];
const REQUIRED = ['Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftFoot', 'RightFoot', 'LeftArm', 'RightArm', 'LeftHand', 'RightHand'];

export function bodyOf(model, rest) {
  const index = (name) => model.byName.get(name);
  const missing = REQUIRED.filter((name) => index(name) === undefined);
  if (missing.length) throw new Error(`not on the Studio skeleton: no ${missing.join(', ')}`);
  const pick = (...names) => names.map(index).find((k) => k !== undefined);
  const leg = (distance(rest.at[index('LeftUpLeg')], rest.at[index('LeftFoot')]) + distance(rest.at[index('RightUpLeg')], rest.at[index('RightFoot')])) / 2;
  const hands = SIDES.map((side) => ({
    name: `${side}Hand`,
    kind: 'hand',
    side,
    point: pick(`${side}HandMiddle1`, `${side}Hand`),
    root: index(`${side}Arm`),
    low: [pick(`${side}HandMiddle4`, `${side}HandMiddle1`, `${side}Hand`), index(`${side}Hand`)],
  }));
  const feet = SIDES.map((side) => ({
    name: `${side}Foot`,
    kind: 'foot',
    side,
    point: pick(`${side}ToeBase`, `${side}Foot`),
    root: index(`${side}UpLeg`),
    ankle: index(`${side}Foot`),
    toe: pick(`${side}ToeBase`, `${side}Foot`),
  }));
  const under = (node, top) => {
    for (let k = model.nodes[node].parent; k !== undefined; k = model.nodes[k].parent) if (k === top) return true;
    return false;
  };
  const sockets = model.nodes.filter((node) => node.name.startsWith('socket_')).flatMap((node) => {
    const hand = hands.find((each) => under(node.index, index(each.name)));
    return hand ? [{ ...hand, name: node.name, kind: 'socket', point: node.index }] : [];
  });
  for (const ends of [hands, feet, sockets]) for (const end of ends) end.reach = distance(rest.at[end.root], rest.at[end.point]);
  return {
    index,
    leg,
    hips: index('Hips'),
    hands,
    feet,
    ends: [...hands, ...feet, ...sockets],
    restToe: Math.min(...feet.map((foot) => rest.at[foot.toe][1])),
    restAnkle: Math.min(...feet.map((foot) => rest.at[foot.ankle][1])),
  };
}

export function facing(body, frame) {
  const across = sub(frame.at[body.index('LeftUpLeg')], frame.at[body.index('RightUpLeg')]);
  return unit(flat(cross(across, [0, 1, 0])));
}

export const reachOf = (end, frame) => length(sub(frame.at[end.point], frame.at[end.root]));
