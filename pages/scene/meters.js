const SHOWN_EVERY_MS = 500;
const KEPT_FRAMES = 60;
const average = (values) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);
const ms = (value) => (value === null ? 'none yet' : `${value.toFixed(2)} ms`);
const count = (n) => Math.round(n).toLocaleString('en-GB');

function make(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function countedCalls(gl) {
  const counter = { calls: 0 };
  for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(gl))) {
    const original = gl[name];
    if (typeof original !== 'function' || name === 'constructor') continue;
    gl[name] = (...args) => {
      counter.calls++;
      return original.apply(gl, args);
    };
  }
  return counter;
}

export function createMeters(studio, { timed = true } = {}) {
  const { renderer } = studio, gl = renderer.getContext();
  const timer = timed ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const frames = [], gpu = [], waiting = [];
  let on = false, glCalls = null, callsAtStart = 0, last = { draws: 0, triangles: 0, calls: 0 }, query = null, keepDrawing = false, shownAt = 0;
  const rows = Object.fromEntries(['frame', 'gpu', 'draws', 'triangles', 'calls'].map((name) => [name, make('output')]));
  const keep = make('input', { type: 'checkbox' });
  keep.addEventListener('change', () => {
    keepDrawing = keep.checked;
    if (keepDrawing) requestAnimationFrame(tick);
  });
  const line = (label, output, title) => make('label', { className: 'meter', title }, [make('span', { textContent: label }), output]);
  const box = make('section', { className: 'meters' }, [
    make('h2', { textContent: 'Meters' }),
    line('Frame', rows.frame, 'Time between drawn frames, the average of the last 60; the page draws only while something moves, unless Draw every frame is on'),
    line('Graphics card', rows.gpu, timer ? 'Time the graphics card spent on the last frames, by a WebGL timer query' : 'This browser gives no WebGL timer query (EXT_disjoint_timer_query_webgl2)'),
    line('Draws', rows.draws, 'Draw calls of the last frame, every pass counted'),
    line('Triangles', rows.triangles, 'Triangles of the last frame, every pass counted'),
    line('GL calls', rows.calls, 'Every WebGL call of the last frame'),
    make('label', { className: 'meter', title: 'Draws a frame every time the screen does, so the frame time means something' }, [keep, make('span', { textContent: 'Draw every frame' })]),
  ]);

  function tick() {
    if (!keepDrawing || !on) return;
    studio.invalidate();
    requestAnimationFrame(tick);
  }

  function collect() {
    while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const done = waiting.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(done, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(done);
      if (gpu.length > KEPT_FRAMES) gpu.shift();
    }
  }

  function show() {
    rows.frame.textContent = frames.length ? `${ms(average(frames))}, ${Math.round(1000 / average(frames))} a second` : 'none yet';
    rows.gpu.textContent = timer ? ms(average(gpu)) : 'no timer query';
    rows.draws.textContent = count(last.draws);
    rows.triangles.textContent = count(last.triangles);
    rows.calls.textContent = count(last.calls);
  }

  return {
    box,
    open(yes) {
      on = yes;
      if (on && !glCalls) glCalls = countedCalls(gl);
      if (on) show();
      if (on && keepDrawing) requestAnimationFrame(tick);
    },
    before() {
      if (!on) return;
      renderer.info.autoReset = false;
      renderer.info.reset();
      callsAtStart = glCalls.calls;
      if (timer && !query) {
        query = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      }
    },
    after(drew, elapsedMs) {
      if (!on) return;
      if (query) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        waiting.push(query);
        query = null;
      }
      renderer.info.autoReset = true;
      if (drew) {
        last = { draws: renderer.info.render.calls, triangles: renderer.info.render.triangles, calls: glCalls.calls - callsAtStart };
        frames.push(elapsedMs);
        if (frames.length > KEPT_FRAMES) frames.shift();
      }
      if (timer) collect();
      const now = performance.now();
      if (now - shownAt > SHOWN_EVERY_MS) {
        shownAt = now;
        show();
      }
    },
  };
}
