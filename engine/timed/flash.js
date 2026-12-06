import { Color, PointLight, Vector3 } from 'three';

export function createFlashes(parent, count) {
  const lights = Array.from({ length: count }, () => {
    const light = new PointLight(0xffffff, 0, 1, 2);
    light.name = 'timed flash';
    parent.add(light);
    return light;
  });
  const flashes = [];
  const ranked = [];
  return {
    create(colour, distance, decay = 2) {
      const flash = { position: new Vector3(), color: new Color(colour), intensity: 0, distance, decay };
      flashes.push(flash);
      return flash;
    },
    drop(flash) {
      const at = flashes.indexOf(flash);
      if (at >= 0) flashes.splice(at, 1);
    },
    clear() {
      for (const flash of flashes) flash.intensity = 0;
    },
    sync() {
      ranked.length = 0;
      for (const flash of flashes) if (flash.intensity > 0) ranked.push(flash);
      ranked.sort((a, b) => b.intensity - a.intensity);
      lights.forEach((light, n) => {
        const flash = ranked[n];
        if (!flash) {
          light.intensity = 0;
          return;
        }
        light.position.copy(flash.position);
        light.color.copy(flash.color);
        light.intensity = flash.intensity;
        light.distance = flash.distance;
        light.decay = flash.decay;
      });
    },
  };
}
