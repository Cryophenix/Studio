const chains = new WeakMap();

export function patchMaterial(material, role, patch, key = role) {
  if (!chains.has(material)) {
    const made = [];
    chains.set(material, made);
    material.onBeforeCompile = (shader) => made.forEach((one) => one.patch(shader));
    material.customProgramCacheKey = () => made.map((one) => one.key).join('|');
  }
  const patches = chains.get(material), at = patches.findIndex((one) => one.role === role);
  if (at < 0) patches.push({ role, key, patch });
  else patches[at] = { role, key, patch };
  return material;
}
