import { ACESFilmicToneMapping, Color, HalfFloatType, LinearSRGBColorSpace, MeshDepthMaterial, NearestFilter, NeutralToneMapping, NoToneMapping, RGBADepthPacking, SRGBColorSpace, ShaderMaterial, Vector2, WebGLRenderTarget, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const TONES = { aces: ACESFilmicToneMapping, neutral: NeutralToneMapping, none: NoToneMapping };
export const PICTURE = { tone: 'aces', exposure: 1, soft: true, bloom: { strength: 0.6, radius: 0.4, threshold: 1 } };
const SAMPLES = 4;

const FULL_SCREEN_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SCREEN_HEAD = `
uniform sampler2D uPicture;
uniform float uStrength;
uniform float uTime;
uniform vec2 uResolution;
varying vec2 vUv;
`;
const SCREEN_MAIN = `
void main() {
  gl_FragColor = screen(vUv);
}`;
const COVER_GLSL = `
uniform vec3 uColour;
vec4 screen(vec2 uv) {
  return vec4(mix(texture2D(uPicture, uv).rgb, uColour, uStrength), 1.0);
}`;

function screenPass(composer, { uniforms = {}, glsl }, frame, before = null) {
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, uPicture: { value: null }, uStrength: { value: 0 }, uTime: frame.uTime, uResolution: frame.uResolution },
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader: `${SCREEN_HEAD}${glsl}${SCREEN_MAIN}`,
  });
  const pass = new ShaderPass(material, 'uPicture');
  pass.enabled = false;
  composer.insertPass(pass, before ? composer.passes.indexOf(before) : composer.passes.length);
  return {
    pass,
    uniforms,
    set(strength) {
      material.uniforms.uStrength.value = strength;
      pass.enabled = strength > 0;
    },
    dispose() {
      composer.removePass(pass);
      pass.dispose();
    },
  };
}

export function createPicture(canvas, scene, camera, asked = {}) {
  const look = { ...PICTURE, ...asked, bloom: { ...PICTURE.bloom, ...asked.bloom } };
  if (!(look.tone in TONES)) throw new Error(`no tone ${look.tone}; there are: ${Object.keys(TONES).join(', ')}`);
  const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', reversedDepthBuffer: true });
  const sized = () => [canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight];
  const [width, height] = sized();
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(width, height, false);
  renderer.toneMapping = TONES[look.tone];
  renderer.toneMappingExposure = look.exposure;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;
  const composer = new EffectComposer(renderer, new WebGLRenderTarget(width * devicePixelRatio, height * devicePixelRatio, { type: HalfFloatType, samples: SAMPLES }));
  const bloom = new UnrealBloomPass(new Vector2(width, height), look.bloom.strength, look.bloom.radius, look.bloom.threshold);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.setSize(width, height);
  const covered = new Color();
  const cover = screenPass(composer, { uniforms: { uColour: { value: covered } }, glsl: COVER_GLSL }, { uTime: { value: 0 }, uResolution: { value: new Vector2() } });
  const depths = new WebGLRenderTarget(width * devicePixelRatio, height * devicePixelRatio, { minFilter: NearestFilter, magFilter: NearestFilter });
  const asDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  const far = renderer.state.buffers.depth.getReversed() ? { colour: new Color(0, 0, 0), alpha: 0 } : { colour: new Color(1, 1, 1), alpha: 1 };
  const kept = new Color();
  let exposure = look.exposure;
  const gl = renderer.getContext();
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer,
    look,
    screens: { add: (spec, frame) => screenPass(composer, spec, frame, cover.pass) },
    cover(colour, amount) {
      covered.setStyle(colour, LinearSRGBColorSpace);
      cover.set(amount);
    },
    card: named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    depths: depths.texture,
    setBloom(on) {
      bloom.enabled = on;
    },
    exposure(own) {
      exposure = own ?? look.exposure;
    },
    expose(times) {
      renderer.toneMappingExposure = exposure * times;
    },
    depth(left) {
      const shown = left.map((object) => object.visible);
      const behind = scene.background, alpha = renderer.getClearAlpha();
      renderer.getClearColor(kept);
      for (const object of left) object.visible = false;
      scene.background = null;
      scene.overrideMaterial = asDepth;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(depths);
      renderer.setClearColor(far.colour, far.alpha);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(kept, alpha);
      renderer.shadowMap.autoUpdate = true;
      scene.overrideMaterial = null;
      scene.background = behind;
      left.forEach((object, n) => {
        object.visible = shown[n];
      });
    },
    resize() {
      const [w, h] = sized();
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      depths.setSize(w * devicePixelRatio, h * devicePixelRatio);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    render() {
      composer.render();
    },
    renderEveryPass() {
      const off = composer.passes.filter((pass) => !pass.enabled);
      for (const pass of off) pass.enabled = true;
      composer.render();
      for (const pass of off) pass.enabled = false;
    },
  };
}
