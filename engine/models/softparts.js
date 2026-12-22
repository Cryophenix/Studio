const SOFT_NODE = /(^|_)(hair|ponytail|lock|braid|ear|wing|feathers?|tail)(_|$)/i;
const HARD_NODE = /(scarf|coat)_tail|tassel|charm/i;

export const isSoftPart = (node, material = '') => !HARD_NODE.test(node) && (SOFT_NODE.test(node) || /^hair/.test(material));
