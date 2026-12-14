const QUERY_PATIENCE_MS = 2000;
const NANOSECONDS_A_MILLISECOND = 1e6;

const rounded = (ms) => Number(ms.toFixed(3));

export function createMeter(renderer) {
  const gl = renderer.getContext();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let started = 0, query = null;

  async function gpuMs(asked) {
    const until = performance.now() + QUERY_PATIENCE_MS;
    while (!gl.getQueryParameter(asked, gl.QUERY_RESULT_AVAILABLE)) {
      if (performance.now() > until) return null;
      await new Promise((resume) => setTimeout(resume, 1));
    }
    const ms = gl.getParameter(timer.GPU_DISJOINT_EXT) ? null : gl.getQueryParameter(asked, gl.QUERY_RESULT) / NANOSECONDS_A_MILLISECOND;
    gl.deleteQuery(asked);
    return ms;
  }

  return {
    timer: timer ? 'gpu' : 'none',
    begin() {
      renderer.info.reset();
      if (timer) {
        query = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      }
      started = performance.now();
    },
    end() {
      const cpu = performance.now() - started;
      const asked = query;
      query = null;
      if (asked) gl.endQuery(timer.TIME_ELAPSED_EXT);
      const { calls, triangles, points } = renderer.info.render;
      const { geometries, textures } = renderer.info.memory;
      return {
        drawCalls: calls,
        triangles,
        points,
        memory: { geometries, textures, programs: renderer.info.programs?.length ?? 0 },
        cpu: rounded(cpu),
        gpu: asked ? gpuMs(asked).then((ms) => (ms === null ? null : rounded(ms))) : Promise.resolve(null),
      };
    },
  };
}

export function spread(samples) {
  const sorted = samples.filter((ms) => ms !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const middle = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { median: rounded(median), low: sorted[0], high: sorted.at(-1) };
}
