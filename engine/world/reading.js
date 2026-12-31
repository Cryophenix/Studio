const GAP = 12 * 1024;
const MOST = 3 * 1024 * 1024;
const LANES = 6;

export function createReader(urls, { lanes = LANES } = {}) {
  const waiting = new Set();
  let running = 0, asked = false, bytes = 0, requests = 0;

  async function fetched(pack, from, to) {
    const response = await fetch(urls[pack], { cache: 'no-store', headers: { Range: `bytes=${from}-${to - 1}` } });
    if (response.status !== 206) throw new Error(`${urls[pack]}: HTTP ${response.status} for bytes ${from} to ${to}`);
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.byteLength !== to - from) throw new Error(`${urls[pack]}: ${body.byteLength} bytes in place of ${to - from}: the pack was made again, open the page again`);
    bytes += body.byteLength;
    requests++;
    return body;
  }

  function taken() {
    let first = null, best = Infinity;
    for (const job of waiting) {
      job.now = job.rank();
      if (job.now === Infinity) {
        waiting.delete(job);
        job.resolve(null);
      } else if (job.now < best) [first, best] = [job, job.now];
    }
    if (!first) return null;
    const near = [...waiting].filter((job) => job.pack === first.pack && Math.floor(job.now) === Math.floor(best)).sort((a, b) => a.from - b.from), jobs = [first];
    const at = near.indexOf(first);
    let from = first.from, to = first.to;
    for (let k = at + 1; k < near.length && near[k].from - to <= GAP && near[k].to - from <= MOST; k++) {
      jobs.push(near[k]);
      to = Math.max(to, near[k].to);
    }
    for (let k = at - 1; k >= 0 && from - near[k].to <= GAP && to - near[k].from <= MOST; k--) {
      jobs.push(near[k]);
      from = Math.min(from, near[k].from);
    }
    for (const job of jobs) waiting.delete(job);
    return { pack: first.pack, from, to, jobs };
  }

  function work() {
    asked = false;
    while (running < lanes) {
      const next = taken();
      if (!next) return;
      running++;
      fetched(next.pack, next.from, next.to).then(
        (body) => { for (const { from, to, resolve } of next.jobs) resolve(body.subarray(from - next.from, to - next.from)); },
        (error) => { for (const { reject } of next.jobs) reject(error); },
      ).finally(() => {
        running--;
        wake();
      });
    }
  }

  function wake() {
    if (asked) return;
    asked = true;
    queueMicrotask(work);
  }

  return {
    read([pack, at, length], rank = () => 0) {
      return new Promise((resolve, reject) => {
        waiting.add({ pack, from: at, to: at + length, rank, resolve, reject });
        wake();
      });
    },
    facts: () => ({ bytes, requests, running, waiting: waiting.size }),
  };
}
