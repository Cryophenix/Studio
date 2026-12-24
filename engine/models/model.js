import { Box3, Group, Matrix4, Mesh } from 'three';

const COPY_READERS_ORDER = -1;

class FixedPart extends Mesh {
  updateWorldMatrix(updateParents, updateChildren) {
    super.updateWorldMatrix(updateParents, updateChildren, true);
  }
}

export class Model {
  constructor(id, asset, parts) {
    this.id = id;
    this.asset = asset;
    this.parts = parts;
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
    return new Model(this.id, this.asset, this.parts.map((part) => ({ ...part, matrix: by.clone().multiply(part.matrix) })));
  }

  object(level = 0) {
    const object = new Group();
    for (const part of this.parts) {
      const mesh = new FixedPart(part.levels[Math.min(level, part.levels.length - 1)], part.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.matrix);
      if (part.crystal) Object.assign(mesh, { customDepthMaterial: part.crystal.shadow, castShadow: true, receiveShadow: false, renderOrder: COPY_READERS_ORDER, onBeforeRender: part.crystal.before });
      object.add(mesh);
    }
    return object;
  }
}
