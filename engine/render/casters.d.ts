import type { Material, Object3D } from 'three';

export function shadowCasters(scene: Object3D, twins: Map<string, Material>, lit?: boolean): Object3D | null;
