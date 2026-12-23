(() => {
  if (window.studioMeasure) return;
  const TIME_ELAPSED = 0x88bf;
  const DRAWS = { drawArrays: [0, 2, null], drawElements: [0, 1, null], drawArraysInstanced: [0, 2, 3], drawElementsInstanced: [0, 1, 4], drawRangeElements: [0, 3, null] };
  const MANY = 'WEBGL_multi_draw';
  const CREATES = { createTexture: 'textures', createBuffer: 'buffers', createProgram: 'programs', createFramebuffer: 'framebuffers' };
  const DELETES = { deleteTexture: 'textures', deleteBuffer: 'buffers', deleteProgram: 'programs', deleteFramebuffer: 'framebuffers' };
  const PENDING_FRAMES = 30;
  const KINDS = [['models', /\.(glb|gltf)(\?|$)/i], ['images', /\.(png|jpe?g|webp|ktx2|basis|avif|hdr|exr)(\?|$)/i], ['data', /\.(json|bin)(\?|$)/i], ['sound', /\.(ogg|mp3|wav|m4a)(\?|$)/i], ['code', /\.(m?js|ts|css|html)(\?|$)|\/@/i], ['other', /./]];
  const raf = window.requestAnimationFrame.bind(window);
  const contexts = new Set();
  const raw = new Map();
  const alive = { textures: 0, buffers: 0, programs: 0, framebuffers: 0 };
  const state = { measuring: false, frame: null, made: null, timing: true, pageTimes: false, open: new Map(), pending: [], gpu: new Map(), index: -1 };

  const trianglesOf = (gl, mode, count) => (mode === gl.TRIANGLES ? count / 3 : mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN ? Math.max(0, count - 2) : 0);
  const call = (gl, name, ...args) => raw.get(Object.getPrototypeOf(gl)).get(name).apply(gl, args);
  const timerOf = (gl) => (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? call(gl, 'getExtension', 'EXT_disjoint_timer_query_webgl2') : null);

  function begin(gl) {
    if (!state.timing || state.pageTimes || state.open.has(gl)) return;
    const timer = timerOf(gl);
    if (!timer) return;
    const query = call(gl, 'createQuery');
    call(gl, 'beginQuery', TIME_ELAPSED, query);
    state.open.set(gl, query);
  }

  function endAll(keep) {
    for (const [gl, query] of state.open) {
      call(gl, 'endQuery', TIME_ELAPSED);
      if (keep) state.pending.push({ gl, query, index: state.index });
      else call(gl, 'deleteQuery', query);
    }
    state.open.clear();
  }

  function readBack() {
    const left = [];
    for (const item of state.pending) {
      const { gl, query, index } = item;
      if (!call(gl, 'getQueryParameter', query, gl.QUERY_RESULT_AVAILABLE)) {
        left.push(item);
        continue;
      }
      const timer = timerOf(gl);
      const ns = call(gl, 'getQueryParameter', query, gl.QUERY_RESULT);
      call(gl, 'deleteQuery', query);
      if (timer && call(gl, 'getParameter', timer.GPU_DISJOINT_EXT)) continue;
      state.gpu.set(index, (state.gpu.get(index) ?? 0) + ns / 1e6);
    }
    state.pending = left;
  }

  function wrap(proto) {
    const own = new Map();
    raw.set(proto, own);
    for (const name of Object.getOwnPropertyNames(proto)) {
      const described = Object.getOwnPropertyDescriptor(proto, name);
      if (name === 'constructor' || typeof described.value !== 'function') continue;
      const original = described.value;
      own.set(name, original);
      const draw = DRAWS[name], made = CREATES[name], gone = DELETES[name];
      proto[name] = function (...args) {
        contexts.add(this);
        if (name === 'beginQuery' && args[0] === TIME_ELAPSED && !state.pageTimes) {
          state.pageTimes = true;
          endAll(false);
        }
        if (state.measuring) {
          begin(this);
          state.frame.calls++;
          if (draw) {
            const instances = draw[2] === null ? 1 : args[draw[2]];
            state.frame.draws++;
            state.frame.triangles += trianglesOf(this, args[draw[0]], args[draw[1]]) * instances;
          }
          if (made) state.made[made]++;
        }
        if (made) alive[made]++;
        if (gone && args[0]) alive[gone]--;
        const answer = original.apply(this, args);
        return name === 'getExtension' && args[0] === MANY && answer ? countedMany(this, answer) : answer;
      };
    }
  }

  function countedMany(gl, extension) {
    if (extension.isCounted) return extension;
    const instanced = extension.multiDrawElementsInstancedWEBGL.bind(extension);
    extension.isCounted = true;
    extension.multiDrawElementsInstancedWEBGL = (mode, counts, countsAt, type, offsets, offsetsAt, copies, copiesAt, size) => {
      if (state.measuring) {
        begin(gl);
        state.frame.calls++;
        state.frame.draws += size;
        for (let k = 0; k < size; k++) state.frame.triangles += trianglesOf(gl, mode, counts[countsAt + k]) * copies[copiesAt + k];
      }
      return instanced(mode, counts, countsAt, type, offsets, offsetsAt, copies, copiesAt, size);
    };
    return extension;
  }

  for (const Context of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (Context) wrap(Context.prototype);

  const emptyFrame = () => ({ calls: 0, draws: 0, triangles: 0 });

  function frames(count, { gpu = true } = {}) {
    return new Promise((done) => {
      Object.assign(state, { measuring: false, frame: emptyFrame(), made: { textures: 0, buffers: 0, programs: 0, framebuffers: 0 }, timing: gpu, pending: [], gpu: new Map(), index: -1 });
      const intervals = [], perFrame = [];
      let last = null;
      const finish = () => {
        state.measuring = false;
        endAll(true);
        let waited = 0;
        const settle = () => {
          readBack();
          if (state.pending.length && waited++ < PENDING_FRAMES) return raf(settle);
          const gpuMs = perFrame.map((_, k) => state.gpu.get(k)).filter((ms) => ms !== undefined);
          done({ intervals, perFrame, gpuMs, gpuTimed: gpu && !state.pageTimes && gpuMs.length > 0, pageTimesGpu: state.pageTimes, made: state.made, alive: { ...alive }, contexts: contexts.size });
        };
        raf(settle);
      };
      const tick = (now) => {
        if (state.measuring) {
          endAll(true);
          perFrame.push(state.frame);
          state.frame = emptyFrame();
          readBack();
        }
        state.index++;
        state.measuring = true;
        if (last !== null) intervals.push(now - last);
        last = now;
        if (intervals.length >= count) return finish();
        raf(tick);
      };
      raf(tick);
    });
  }

  function device() {
    const gl = [...contexts][0] ?? document.createElement('canvas').getContext('webgl2');
    if (!gl) return { renderer: 'no WebGL', vendor: '', timer: false, contexts: 0 };
    const info = call(gl, 'getExtension', 'WEBGL_debug_renderer_info');
    return {
      renderer: info ? call(gl, 'getParameter', info.UNMASKED_RENDERER_WEBGL) : call(gl, 'getParameter', gl.RENDERER),
      vendor: info ? call(gl, 'getParameter', info.UNMASKED_VENDOR_WEBGL) : call(gl, 'getParameter', gl.VENDOR),
      timer: Boolean(timerOf(gl)),
      contexts: contexts.size,
    };
  }

  function load() {
    const navigation = performance.getEntriesByType('navigation')[0];
    const bytes = {}, files = {};
    const all = performance.getEntriesByType('resource').map((entry) => ({ file: entry.name, bytes: entry.transferSize || entry.encodedBodySize || 0 }));
    for (const entry of all) {
      const kind = KINDS.find(([, pattern]) => pattern.test(entry.file))[0];
      bytes[kind] = (bytes[kind] ?? 0) + entry.bytes;
      files[kind] = (files[kind] ?? 0) + 1;
    }
    return {
      domMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
      loadEventMs: navigation ? Math.round(navigation.loadEventEnd) : null,
      bytes, files,
      largest: all.sort((a, b) => b.bytes - a.bytes).slice(0, 6),
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    };
  }

  window.studioMeasure = { frames, device, load, alive: () => ({ ...alive }) };
})();
