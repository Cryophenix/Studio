import { ARENAS, openArena } from 'virtual:studio-arena';
import { drawnAfter } from './shot.js';

const WORD = 'arena';
const KEPT = 'studio.arena';
const SCENE_WORDS = ['background', 'environment', 'environmentIntensity', 'fog', 'onBeforeRender'];

const wordsOf = (scene) => Object.fromEntries(SCENE_WORDS.map((word) => [word, scene[word]]));

export const isArena = (id) => ARENAS.some((one) => one.id === id);

export function arenaAsked(own, { kept = KEPT, usual = ARENAS[0]?.id } = {}) {
  const known = (id) => isArena(id) || own.some((one) => one.id === id);
  return [new URLSearchParams(location.search).get(WORD), localStorage.getItem(kept), usual].find((id) => id && known(id)) ?? own[0].id;
}

export function arenaSelect(label, { own, value, onPick, kept = KEPT }) {
  const select = document.createElement('select');
  const option = ({ id, name }) => new Option(name, id);
  label.className = 'picker';
  label.title = 'The arena: the landscape behind';
  select.append(...own.filter((one) => one.first).map(option), ...ARENAS.map(option), ...own.filter((one) => !one.first).map(option));
  select.value = value;
  select.addEventListener('change', () => {
    if (kept) {
      localStorage.setItem(kept, select.value);
      const words = new URLSearchParams(location.search);
      words.set(WORD, select.value);
      history.replaceState(null, '', `?${words}${location.hash}`);
    }
    select.blur();
    onPick(select.value);
  });
  label.replaceChildren('Arena', select);
  label.hidden = select.options.length < 2;
  return select;
}

export function arenaIn(scene, renderer, view) {
  let open = null, kept = null, asked = 0, dimmed = 1;

  function leave() {
    if (!open) return;
    Object.assign(scene, kept.scene);
    renderer.toneMappingExposure = kept.exposure;
    open.close();
    open = null;
  }

  async function change(id) {
    const turn = ++asked;
    const made = isArena(id) ? await openArena(renderer, id) : null;
    if (turn !== asked) {
      made?.close();
      return false;
    }
    leave();
    if (!made) return true;
    kept = { scene: wordsOf(scene), exposure: renderer.toneMappingExposure };
    Object.assign(scene, wordsOf(made.scene));
    renderer.toneMappingExposure = made.exposure;
    scene.add(made.set);
    open = made;
    dimmed = 1;
    return true;
  }

  return {
    has: isArena,
    get on() {
      return open;
    },
    async show(id) {
      view.classList.add('arena-opening');
      const changed = change(id);
      drawnAfter(changed);
      try {
        const done = await changed;
        if (done) view.classList.remove('arena-opening');
        return done;
      } catch (error) {
        view.classList.remove('arena-opening');
        throw error;
      }
    },
    dim(left) {
      if (!open || left === dimmed) return;
      dimmed = left;
      open.dim(left);
      scene.environmentIntensity = open.scene.environmentIntensity * left;
    },
  };
}
