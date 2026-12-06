/**
 * Vendored from LinearAbiltyCastingThreeJS (MIT, Copyright (c) 2026
 * mohamedachrefelouafi) — utils/ObjectPool.js.
 * Unmodified.
 * See ATTRIBUTION.md.
 */
export class ObjectPool {
  constructor(factory, reset = null, prewarm = 0) {
    this.factory = factory;
    this.reset = reset;
    this.free = [];
    this.activeCount = 0;
    for (let i = 0; i < prewarm; i++) this.free.push(factory());
  }

  acquire() {
    const item = this.free.pop() ?? this.factory();
    this.activeCount++;
    return item;
  }

  release(item) {
    if (!item) return;
    this.reset?.(item);
    this.free.push(item);
    this.activeCount = Math.max(0, this.activeCount - 1);
  }

  dispose(disposer) {
    if (disposer) this.free.forEach(disposer);
    this.free.length = 0;
    this.activeCount = 0;
  }
}
