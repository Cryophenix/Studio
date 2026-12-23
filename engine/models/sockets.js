import { Object3D } from 'three';

export function socketsFrom(motion, root) {
  motion.traverse((node) => {
    if (!node.name.startsWith('socket_') || root.getObjectByName(node.name)) return;
    const holder = root.getObjectByName(node.parent.name);
    if (!holder) return;
    const socket = new Object3D();
    socket.name = node.name;
    socket.position.copy(node.position);
    socket.quaternion.copy(node.quaternion);
    socket.scale.copy(node.scale);
    holder.add(socket);
  });
}
