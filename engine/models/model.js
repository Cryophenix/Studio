import { Box3, Group, Matrix4, Mesh } from 'three';

export function grownPart(mesh, part) {
  if (!part.crystal) return;
  mesh.customDepthMaterial = part.crystal.shadow;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  part.crystal.seeThrough?.([mesh]);
}

class FixedPart extends Mesh {
  updateWorldMatrix(updateParents, updateChildren) {
    super.updateWorldMatrix(updateParents, updateChildren, true);
  }
}

export class Model {
  constructor(id, asset, parts, lighter = null) {
    this.id = id;
    this.asset = asset;
    this.parts = parts;
    this.levelled = Boolean(lighter);
    this.lighter = lighter;
  }

  box() {
    if (!this.whole) {
      this.whole = new Box3();
      for (const part of this.parts) {
        if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
        this.whole.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrix));
      }
    }
    return this.whole;
  }

  fitted() {
    const whole = this.box(), factor = this.asset?.drawnScale?.(whole.max.y - whole.min.y) ?? 1;
    if (factor === 1) return this;
    const by = new Matrix4().makeScale(factor, factor, factor);
    return new Model(this.id, this.asset, this.parts.map((part) => ({ ...part, matrix: by.clone().multiply(part.matrix) })), this.lighter);
  }

  object(level = 0) {
    const object = new Group();
    for (const part of this.parts) {
      const mesh = new FixedPart(part.levels[Math.min(level, part.levels.length - 1)], part.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.matrix);
      grownPart(mesh, part);
      object.add(mesh);
    }
    return object;
  }
}
