import { register } from 'node:module';

let registered = false;

export function importAsVite() {
  if (registered) return;
  registered = true;
  register(new URL('./viteHooks.mjs', import.meta.url));
}
