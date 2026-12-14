import { DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three';

const RING_ABOVE_THE_GROUND = 0.01;
const MOST_DOTS = 256;

const settings = {
  beats: { contact: 0.5 },
  freezes: [{ at: 'contact', seconds: 0.1 }],
  shakes: [{ at: 'contact', seconds: 0.25, strength: 0.04 }],
  flashes: [{ at: 'contact', seconds: 0.12, strength: 0.5 }],
  dims: [{ at: 'contact', seconds: 0.5, amount: 0.4 }],
  ring: { radius: 1.2, seconds: 0.6, colour: '#ffffff' },
  dots: { perSecond: 90, size: 0.1, life: 0.3, drift: 0.2, colour: '#ffd27a' },
};

const ranges = {
  'beats.contact': { min: 0, max: 1.5, step: 0.01, label: 'Contact (s)' },
  'ring.radius': { min: 0.2, max: 3, step: 0.05, label: 'Ring radius (m)' },
  'ring.seconds': { min: 0.1, max: 1, step: 0.05, label: 'Ring seconds' },
  'ring.colour': { label: 'Ring colour' },
  'dots.perSecond': { min: 0, max: 240, step: 1, label: 'Dots a second' },
  'dots.size': { min: 0.02, max: 0.5, step: 0.01, label: 'Dot size (m)' },
  'dots.life': { min: 0.05, max: 1, step: 0.05, label: 'Dot life (s)' },
  'dots.drift': { min: 0, max: 2, step: 0.05, label: 'Dot drift (m/s)' },
  'dots.colour': { label: 'Dot colour' },
};

export default {
  label: 'Example: a ring and a line of dots',
  stage: { clip: 'Sword_Slash', length: 1.3, range: 1.4, react: { clip: 'HitRecieve', at: 'contact' } },
  settings,
  ranges,
  create(host) {
    const { ParticleShape, RateEmitter, getColor } = host.base;
    const ring = new Mesh(new RingGeometry(0.94, 1, 64), new MeshBasicMaterial({ side: DoubleSide, transparent: true, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    host.scene.add(ring);
    const dots = host.particles.get('example.dots', { capacity: MOST_DOTS, shape: ParticleShape.SOFT, additive: true });
    const white = getColor('#ffffff');
    dots.setGradient(white, white, white, white);
    dots.uniforms.uGravity.value.set(0, 0, 0);
    dots.uniforms.uTurbulence.value = 0;
    host.warm(dots.object3D);
    const rate = new RateEmitter();
    let inputs = null, age = 0;

    return {
      start(given) {
        inputs = given;
        age = 0;
        rate.reset();
      },
      step(dt) {
        if (!inputs) return;
        age += dt;
        const since = age - settings.beats.contact;
        ring.visible = since > 0 && since <= settings.ring.seconds;
        if (ring.visible) {
          const under = inputs.points.targetFeet.position;
          const grown = since / settings.ring.seconds;
          ring.position.set(under.x, host.ground.y + RING_ABOVE_THE_GROUND, under.z);
          ring.scale.setScalar(settings.ring.radius * grown);
          ring.material.color.set(settings.ring.colour);
          ring.material.opacity = 1 - grown;
        }
        const tip = inputs.points.bladeTip;
        host.emit(dots, rate.tick(dt, settings.dots.perSecond), { position: tip.position, direction: tip.direction, speed: settings.dots.drift, spread: 0.6, size: settings.dots.size, life: settings.dots.life, tint: getColor(settings.dots.colour) });
      },
      clear() {
        inputs = null;
        ring.visible = false;
      },
      facts() {
        return { live: inputs ? 1 : 0, ring: ring.visible };
      },
    };
  },
};
