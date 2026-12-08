(settings) => {
  if (window.studioClock) return;
  const START = 1000;
  const realFrame = window.requestAnimationFrame.bind(window);
  const realTimeout = window.setTimeout.bind(window);
  const RealDate = Date;
  const realNow = performance.now.bind(performance);
  let realAt = realNow();
  const noon = new RealDate(2026, 5, 21, 12).getTime();
  const seen = new WeakMap();
  let now = START, mark = settings.markMs, phase = 'loading', pending = 0, finished = null, lastFrame = null, looping = false, shots = 0;
  let calls = 0, extra = 0, resetting = false;

  const resetCalls = () => {
    calls = 0;
    extra = 0;
    resetting = false;
  };
  const read = () => {
    if (!resetting) {
      resetting = true;
      realTimeout(resetCalls, 0);
    }
    calls += 1;
    if (calls > settings.callsPerTask) extra += settings.leakMs;
    return now + extra;
  };
  const dateNow = () => Math.floor(noon + read() - mark);

  function startOf(thing) {
    if (!seen.has(thing)) seen.set(thing, shots ? now : START);
    return seen.get(thing);
  }

  function holdAnimations() {
    for (const animation of document.getAnimations?.() ?? []) {
      const from = startOf(animation);
      if (animation.playState !== 'paused') animation.pause();
      animation.currentTime = now - from;
    }
    for (const svg of document.querySelectorAll('svg')) {
      if (typeof svg.pauseAnimations !== 'function') continue;
      const at = (now - startOf(svg)) / 1000;
      if (!svg.animationsPaused()) svg.pauseAnimations();
      svg.setCurrentTime(at);
    }
    for (const video of document.querySelectorAll('video:not([data-own-time])')) {
      const at = (now - startOf(video)) / 1000;
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - at) > 0.001) video.currentTime = at;
    }
  }

  function advance(frameTime) {
    if (frameTime === lastFrame) return;
    lastFrame = frameTime;
    const real = realNow(), elapsed = real - realAt;
    realAt = real;
    if (phase === 'loading') now += Math.min(settings.loadingMostMs, Math.max(settings.stepMs, elapsed));
    else if (pending > 0) {
      now += settings.stepMs;
      pending -= 1;
      if (!pending) {
        phase = 'still';
        const done = finished;
        finished = null;
        realFrame(() => done?.(now));
      }
    }
    holdAnimations();
  }

  const loop = (frameTime) => {
    advance(frameTime);
    if (phase === 'still') looping = false;
    else realFrame(loop);
  };
  const keepTicking = () => {
    if (looping) return;
    looping = true;
    realFrame(loop);
  };

  function step(frames) {
    pending = Math.max(1, frames);
    phase = 'stepping';
    keepTicking();
    return new Promise((done) => { finished = done; });
  }

  window.requestAnimationFrame = (callback) => realFrame((frameTime) => {
    advance(frameTime);
    callback(now);
  });
  performance.now = read;

  function VirtualDate(...args) {
    if (!new.target) return new RealDate(dateNow()).toString();
    return Reflect.construct(RealDate, args.length ? args : [dateNow()], new.target);
  }
  VirtualDate.prototype = RealDate.prototype;
  VirtualDate.now = dateNow;
  VirtualDate.parse = RealDate.parse;
  VirtualDate.UTC = RealDate.UTC;
  Object.defineProperty(RealDate.prototype, 'constructor', { value: VirtualDate, writable: true, configurable: true });
  window.Date = VirtualDate;

  try {
    Object.defineProperty(document.timeline, 'currentTime', { get: () => now, configurable: true });
  } catch {}

  if (settings.seed !== null) {
    let state = settings.seed >>> 0;
    Math.random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  window.studioClock = {
    now: () => now,
    loading() {
      phase = 'loading';
      keepTicking();
    },
    shoot(frames, pictureMs) {
      shots += 1;
      mark = pictureMs;
      now = pictureMs - Math.max(1, frames) * settings.stepMs;
      holdAnimations();
      return step(frames);
    },
    run(ms) {
      return step(Math.round(ms / settings.stepMs));
    },
  };
  keepTicking();
}
