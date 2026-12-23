export class Spans {
  constructor(size) {
    this.size = size;
    this.free = [[0, size]];
  }

  take(count) {
    const k = this.free.findIndex(([from, to]) => to - from >= count);
    if (k < 0) return -1;
    const span = this.free[k], at = span[0];
    span[0] += count;
    if (span[0] === span[1]) this.free.splice(k, 1);
    return at;
  }

  give(at, count) {
    if (!count) return;
    let k = this.free.findIndex(([from]) => from > at);
    if (k < 0) k = this.free.length;
    this.free.splice(k, 0, [at, at + count]);
    for (const i of [k, k - 1]) {
      const span = this.free[i], next = this.free[i + 1];
      if (!span || !next || span[1] !== next[0]) continue;
      span[1] = next[1];
      this.free.splice(i + 1, 1);
    }
  }

  grow(size) {
    this.give(this.size, size - this.size);
    this.size = size;
  }
}
