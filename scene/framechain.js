import { drawn } from '../render/switches.js';
import { DepthTexture, FloatType, FramebufferTexture, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget } from 'three';

const DISPLAY_FROM = 70;

const SCREEN_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SCREEN = new PlaneGeometry(2, 2);
const SCREEN_CAMERA = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

export function screenPass(fragmentShader, uniforms) {
  const material = new ShaderMaterial({ uniforms, vertexShader: SCREEN_VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
  const mesh = new Mesh(SCREEN, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  return {
    material,
    uniforms: material.uniforms,
    draw(frame, target) {
      frame.renderer.setRenderTarget(target);
      frame.draw(scene, SCREEN_CAMERA);
    },
    dispose() { material.dispose(); },
  };
}

export const SKY_DEPTH = `
  bool fx_isSky(float depth) {
    #ifdef USE_REVERSED_DEPTH_BUFFER
    return depth <= 0.0;
    #else
    return depth >= 1.0;
    #endif
  }
`;

const LINEAR_HEAD = `
  #include <packing>
  #include <tonemapping_pars_fragment>
  ${SKY_DEPTH}
  uniform sampler2D fx_depthMap;
  uniform vec2 fx_clip, fx_unproject;
  vec3 fx_viewPosition(vec2 uv, float viewZ) { return vec3((uv * 2.0 - 1.0) * fx_unproject * -viewZ, viewZ); }
`;

const DEPTH_READ = `
  float fx_depth = texture2D(fx_depthMap, vUv).r;
  float fx_viewZ = perspectiveDepthToViewZ(fx_depth, fx_clip.x, fx_clip.y);
  bool fx_sky = fx_isSky(fx_depth);
`;

function groupShader(group) {
  const heads = group.entries.map((entry) => entry.pass.glsl.head ?? '').join('\n');
  const bodies = (entries) => entries.map((entry) => `{ ${entry.pass.glsl.body} }`).join('\n');
  const linear = group.entries.filter((entry) => entry.order < DISPLAY_FROM), display = group.entries.filter((entry) => entry.order >= DISPLAY_FROM);
  return `
    uniform sampler2D fx_source;
    uniform vec2 fx_texel;
    varying vec2 vUv;
    ${group.linear ? LINEAR_HEAD : ''}
    vec3 fx_tap(vec2 offset) { return texture2D(fx_source, vUv + offset * fx_texel).rgb; }
    ${heads}
    void main() {
      vec4 fx_input = texture2D(fx_source, vUv);
      vec3 c = fx_input.rgb;
      ${group.depth ? DEPTH_READ : ''}
      ${bodies(linear)}
      ${group.linear ? `c = sRGBTransferOETF(vec4(${drawn('tone') ? 'ACESFilmicToneMapping(c)' : 'c'}, 1.0)).rgb;` : ''}
      ${group.linear && display.length ? 'c = clamp(c, 0.0, 1.0);' : ''}
      ${bodies(display)}
      gl_FragColor = vec4(c, fx_input.a);
    }`;
}

function groupsOf(passes, linear, depth) {
  const groups = [];
  let current = null;
  for (const entry of passes) {
    if (!current || (entry.pass.taps && current.entries.length)) {
      current = { entries: [], linear: linear && !groups.length, depth: depth && linear && !groups.length };
      groups.push(current);
    }
    current.entries.push(entry);
  }
  for (const group of groups) group.key = `${group.linear}|${group.depth}|${group.entries.map((entry) => `${entry.id}:${entry.serial}`).join(',')}`;
  return groups;
}

export function createFrames(renderer, camera, copied) {
  const samples = renderer.getContext().getContextAttributes().antialias ? 4 : 0;
  const size = new Vector2();
  const running = new Map();
  const composites = new Map();
  let passes = [];
  let targets = null;
  let serial = 0;
  let armed = false;
  let copyTarget = null;

  const dropTargets = () => {
    if (!targets) return;
    for (const target of Object.values(targets)) target.dispose();
    targets = null;
  };

  const dropCopy = () => {
    copyTarget?.dispose();
    copyTarget = null;
    copied.texture.value = null;
  };

  const ensureCopy = (width, height, linear) => {
    if (copyTarget && copyTarget.width === width && copyTarget.height === height && copyTarget.texture.type === (linear ? HalfFloatType : UnsignedByteType)) return;
    dropCopy();
    copyTarget = new WebGLRenderTarget(width, height, { type: linear ? HalfFloatType : UnsignedByteType, depthBuffer: false });
    renderer.initRenderTarget(copyTarget);
    copied.texture.value = copyTarget.texture;
    copied.display.value = linear ? 0 : 1;
  };

  const ensureTargets = (width, height, linear, depth) => {
    if (targets && targets.width === width && targets.height === height && targets.linear === linear && targets.depth === depth) return;
    dropTargets();
    const display = () => new WebGLRenderTarget(width, height, { type: UnsignedByteType, depthBuffer: false });
    targets = linear
      ? { drawn: new WebGLRenderTarget(width, height, { type: HalfFloatType, samples, ...(depth && { depthTexture: new DepthTexture(width, height, FloatType) }) }), displayA: display(), displayB: display() }
      : { screen: new FramebufferTexture(width, height), displayA: display(), displayB: display() };
    Object.defineProperties(targets, { width: { value: width }, height: { value: height }, linear: { value: linear }, depth: { value: depth } });
    for (const { pass } of passes) pass.setSize(width, height);
  };

  const dropComposites = (keep) => {
    for (const [key, composite] of composites) {
      if (keep.has(key)) continue;
      composite.dispose();
      composites.delete(key);
    }
  };

  const compositeOf = (group) => {
    if (!composites.has(group.key)) {
      const uniforms = { fx_source: { value: null }, fx_texel: { value: new Vector2() } };
      if (group.linear) Object.assign(uniforms, { fx_depthMap: { value: null }, fx_clip: { value: new Vector2() }, fx_unproject: { value: new Vector2() }, toneMappingExposure: { value: 1 } });
      for (const entry of group.entries) Object.assign(uniforms, entry.pass.uniforms);
      composites.set(group.key, screenPass(groupShader(group), uniforms));
    }
    return composites.get(group.key);
  };

  const use = (list) => {
    const wanted = new Set(list.map((entry) => entry.id));
    for (const [id, { pass }] of running) {
      if (wanted.has(id)) continue;
      pass.dispose();
      running.delete(id);
    }
    for (const entry of list) {
      const kept = running.get(entry.id);
      if (kept) {
        kept.pass.update(entry.params);
        continue;
      }
      const pass = entry.code.create(renderer, entry.params);
      if (targets) pass.setSize(targets.width, targets.height);
      running.set(entry.id, { ...entry, pass, serial: ++serial });
    }
    passes = [...running.values()].sort((a, b) => a.order - b.order);
    if (passes.length) return;
    dropTargets();
    dropComposites(new Set());
  };

  const stepOf = (group) => `picture: ${group.entries.map((entry) => entry.id).join('+')}`;

  const takeCopy = (meter) => {
    if (!armed) return;
    armed = false;
    const before = meter.enter('copy');
    meter.add(copyTarget.width * copyTarget.height);
    const gl = renderer.getContext(), draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, draw);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(copyTarget).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, copyTarget.width, copyTarget.height, 0, 0, copyTarget.width, copyTarget.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    meter.enter(before);
  };

  const render = (scene, { draw, compiling = false, enter = () => null, copy = false }) => {
    enter('scene');
    renderer.getDrawingBufferSize(size);
    const depth = passes.some((entry) => entry.needsDepth);
    const linear = passes.some((entry) => entry.order < DISPLAY_FROM) || depth;
    if (copy) ensureCopy(size.x, size.y, linear);
    else if (copyTarget) dropCopy();
    const drawArmed = () => {
      armed = copy && !compiling;
      draw(scene, camera);
      armed = false;
    };
    if (!passes.length) {
      drawArmed();
      return;
    }
    ensureTargets(size.x, size.y, linear, depth);
    const frame = { renderer, draw, camera, width: targets.width, height: targets.height, colour: null, depth: null };
    const groups = groupsOf(passes, targets.linear, depth);
    if (targets.linear) {
      renderer.setRenderTarget(targets.drawn);
      drawArmed();
      frame.colour = targets.drawn.texture;
      frame.depth = targets.drawn.depthTexture;
      for (const entry of passes.filter(({ pass }) => pass.prepare)) {
        enter(`picture: ${entry.id}`);
        entry.pass.prepare(frame);
      }
    } else {
      renderer.setRenderTarget(null);
      drawArmed();
      enter(stepOf(groups[0]));
      if (!compiling) renderer.copyFramebufferToTexture(targets.screen);
      frame.colour = targets.screen;
    }
    let source = frame.colour;
    groups.forEach((group, i) => {
      enter(stepOf(group));
      const composite = compositeOf(group);
      const u = composite.uniforms;
      u.fx_source.value = source;
      u.fx_texel.value.set(1 / targets.width, 1 / targets.height);
      if (group.linear) {
        u.toneMappingExposure.value = renderer.toneMappingExposure;
        u.fx_depthMap.value = frame.depth;
        u.fx_clip.value.set(camera.near, camera.far);
        u.fx_unproject.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
      }
      const into = i === groups.length - 1 ? null : i % 2 ? targets.displayB : targets.displayA;
      composite.draw(frame, into);
      source = into?.texture;
    });
    renderer.setRenderTarget(null);
    dropComposites(new Set(groups.map((group) => group.key)));
  };

  return { use, render, takeCopy };
}
