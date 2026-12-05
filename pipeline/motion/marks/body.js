import { tipOf } from './clip.js';
import { cross, distance, flat, length, sub, unit } from './maths.js';

const SIDES = ['Left', 'Right'];
const REQUIRED = ['Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftFoot', 'RightFoot', 'LeftArm', 'RightArm', 'LeftHand', 'RightHand'];

export function bodyOf(model, rest) {
  const index = (name) => model.byName.get(name);
  const missing = REQUIRED.filter((name) => index(name) === undefined);
  if (missing.length) throw new Error(`not on the Studio skeleton: no ${missing.join(', ')}`);
  const pick = (...names) => names.map(index).find((k) => k !== undefined);
  const leg = (distance(rest.at[index('LeftUpLeg')], rest.at[index('LeftFoot')]) + distance(rest.at[index('RightUpLeg')], rest.at[index('RightFoot')])) / 2;
  const tipUnder = (hand) => model.nodes.find((node) => node.parent !== undefined && node.name === tipOf(model.nodes[node.parent].name) && holds(hand, node.parent));
  const holds = (hand, node) => {
    for (let k = model.nodes[node].parent; k !== undefined; k = model.nodes[k].parent) if (k === index(hand)) return true;
    return false;
  };
  const hands = SIDES.map((side) => {
    const tip = tipUnder(`${side}Hand`);
    return {
      name: `${side}Hand`,
      kind: 'hand',
      side,
      point: tip ? tip.index : pick(`${side}HandMiddle1`, `${side}Hand`),
      timedOn: tip ? model.nodes[tip.parent].name : `${side}Hand`,
      root: index(`${side}Arm`),
      low: [pick(`${side}HandMiddle4`, `${side}HandMiddle1`, `${side}Hand`), index(`${side}Hand`)],
    };
  });
  const feet = SIDES.map((side) => ({
    name: `${side}Foot`,
    kind: 'foot',
    side,
    point: pick(`${side}ToeBase`, `${side}Foot`),
    root: index(`${side}UpLeg`),
    ankle: index(`${side}Foot`),
    toe: pick(`${side}ToeBase`, `${side}Foot`),
  }));
  for (const end of [...hands, ...feet]) end.reach = distance(rest.at[end.root], rest.at[end.point]);
  return {
    index,
    leg,
    hips: index('Hips'),
    hands,
    feet,
    ends: [...hands, ...feet],
    restToe: Math.min(...feet.map((foot) => rest.at[foot.toe][1])),
    restAnkle: Math.min(...feet.map((foot) => rest.at[foot.ankle][1])),
  };
}

export function facing(body, frame) {
  const across = sub(frame.at[body.index('LeftUpLeg')], frame.at[body.index('RightUpLeg')]);
  return unit(flat(cross(across, [0, 1, 0])));
}

export const reachOf = (end, frame) => length(sub(frame.at[end.point], frame.at[end.root]));
