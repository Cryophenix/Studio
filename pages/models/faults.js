const KINDS = [
  { test: /^(.+) carries a scale$/, many: 'bones carry a scale', item: (m) => m[1] },
  { test: /^(.+) is given as a matrix, not translation and rotation$/, many: 'bones are given as a matrix, not translation and rotation', item: (m) => m[1] },
  { test: /^(.+) above Hips carries a transform$/, many: 'nodes above Hips carry a transform', item: (m) => m[1] },
  { test: /^two nodes named (.+)$/, many: 'names are used by two nodes', item: (m) => m[1] },
  { test: /^(.+) hangs on (.+), the skeleton wants (.+)$/, many: 'bones hang on another bone than the skeleton wants', item: (m) => `${m[1]} on ${m[2]} (wants ${m[3]})` },
  { test: /^(.+) is not a joint of the skin$/, many: 'bones are not joints of the skin', item: (m) => m[1] },
  { test: /^extra bone (.+) hangs on (.+), not on a body or extra bone$/, many: 'extra bones hang off the body and extra bones', item: (m) => `${m[1]} on ${m[2]}` },
  { test: /^socket (.+) hangs on (.+), not on a body or extra bone$/, many: 'sockets hang off the body and extra bones', item: (m) => `${m[1]} on ${m[2]}` },
  { test: /^socket (.+) is a joint of the skin: a socket carries no weight$/, many: 'sockets are joints of the skin', item: (m) => m[1] },
  { test: /^(.+) points ([\d.]+) degrees from the T-pose direction \(tolerance [\d.]+\)$/, many: 'bones point away from the T-pose', item: (m) => `${m[1]} ${m[2]} deg` },
  { test: /^(.+): its local \+Y is ([\d.]+) degrees off its line to .+$/, many: 'bones have their local +Y off their line', item: (m) => `${m[1]} ${m[2]} deg` },
  { test: /^(.+): its roll \(local \+Z\) is ([\d.]+) degrees off \(tolerance [\d.]+\)$/, many: 'bones have their roll off', item: (m) => `${m[1]} ${m[2]} deg` },
  { test: /^(.+): skinned to skin \d+, not the one skin$/, many: 'meshes are skinned to another skin', item: (m) => m[1] },
  { test: /^(.+): a skinned mesh node carries a transform$/, many: 'skinned mesh nodes carry a transform', item: (m) => m[1] },
  { test: /^rigid part (.+?) (hangs on|names) .+$/, many: 'rigid parts hang on the wrong node', item: (m) => m[1] },
  { test: /^clip (.+?): (.+)$/, many: 'clip faults', item: (m) => `${m[1]}: ${m[2]}` },
];

export function faultGroups(faults) {
  const groups = [];
  for (const fault of faults) {
    const kind = KINDS.find((one) => one.test.test(fault));
    const group = kind && groups.find((one) => one.kind === kind);
    if (group) group.items.push(kind.item(fault.match(kind.test)));
    else groups.push({ kind, items: kind ? [kind.item(fault.match(kind.test))] : [], lines: [fault] });
    if (group) group.lines.push(fault);
  }
  return groups.map(({ kind, items, lines }) => (kind && items.length > 1 ? { head: `${items.length} ${kind.many}`, items, lines } : { head: lines[0], items: [], lines }));
}
