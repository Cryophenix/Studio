const EPSILON = 1e-9;

export class Flow {
  constructor(nodes) {
    this.nodes = nodes;
    this.head = new Int32Array(nodes).fill(-1);
    this.to = [];
    this.next = [];
    this.room = [];
  }

  link(from, to, forward, backward = 0) {
    if (forward <= 0 && backward <= 0) return;
    for (const [a, b, room] of [[from, to, forward], [to, from, backward]]) {
      this.to.push(b);
      this.room.push(room);
      this.next.push(this.head[a]);
      this.head[a] = this.to.length - 1;
    }
  }

  levelsFrom(source, sink) {
    const level = new Int32Array(this.nodes).fill(-1), queue = new Int32Array(this.nodes);
    let read = 0, write = 0;
    level[source] = 0;
    queue[write++] = source;
    while (read < write) {
      const u = queue[read++];
      for (let e = this.head[u]; e >= 0; e = this.next[e]) {
        const v = this.to[e];
        if (level[v] >= 0 || this.room[e] <= EPSILON) continue;
        level[v] = level[u] + 1;
        queue[write++] = v;
      }
    }
    return level[sink] >= 0 ? level : null;
  }

  push(source, sink, level, arc) {
    const path = [], stack = [source];
    let pushed = 0;
    while (stack.length) {
      const u = stack[stack.length - 1];
      if (u === sink) {
        let least = Infinity;
        for (const e of path) least = Math.min(least, this.room[e]);
        for (const e of path) {
          this.room[e] -= least;
          this.room[e ^ 1] += least;
        }
        pushed += least;
        let cut = path.findIndex((e) => this.room[e] <= EPSILON);
        stack.length = cut + 1;
        path.length = cut;
        continue;
      }
      let e = arc[u];
      while (e >= 0 && (this.room[e] <= EPSILON || level[this.to[e]] !== level[u] + 1)) e = this.next[e];
      arc[u] = e;
      if (e < 0) {
        level[u] = -1;
        stack.pop();
        if (path.length) arc[stack[stack.length - 1]] = this.next[path.pop()];
        continue;
      }
      path.push(e);
      stack.push(this.to[e]);
    }
    return pushed;
  }

  sinkSide(source, sink) {
    this.room = Float64Array.from(this.room);
    for (let level; (level = this.levelsFrom(source, sink));) this.push(source, sink, level, Int32Array.from(this.head));
    const reached = new Uint8Array(this.nodes), stack = [source];
    reached[source] = 1;
    while (stack.length) {
      const u = stack.pop();
      for (let e = this.head[u]; e >= 0; e = this.next[e]) {
        const v = this.to[e];
        if (reached[v] || this.room[e] <= EPSILON) continue;
        reached[v] = 1;
        stack.push(v);
      }
    }
    return Uint8Array.from(reached, (r) => 1 - r);
  }
}
