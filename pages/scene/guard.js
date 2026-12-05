import { guardLimits, watchFrames } from '../../engine/render/guard.js';
import { addressWithProfile, currentProfile, profiles } from '../../engine/render/switches.js';

const TOLD = 'studio-guard';

const labelOf = (name) => profiles().find((profile) => profile.name === name)?.label ?? name;
const lighterThan = (name) => {
  const at = guardLimits.ladder.indexOf(name);
  return at < 0 ? guardLimits.offLadder : guardLimits.ladder[at + 1] ?? null;
};

function banner(element, text) {
  element.querySelector('span').textContent = text;
  element.hidden = false;
}

export function guardFrames(renderer, element, { off = false } = {}) {
  element.querySelector('button').addEventListener('click', () => { element.hidden = true; });
  const told = sessionStorage.getItem(TOLD);
  if (told) {
    sessionStorage.removeItem(TOLD);
    banner(element, told);
  }
  if (off) return { begin() {}, end() {} };
  const profile = currentProfile();

  function stepDown(why) {
    const next = lighterThan(profile);
    if (!next) {
      banner(element, `${why} in ${labelOf(profile)}, the lightest profile: close other programs or make the window smaller.`);
      return;
    }
    const text = `${why} in ${labelOf(profile)}: stepped down to ${labelOf(next)} to spare the computer. Pick ${labelOf(profile)} again under Effects to retry.`;
    sessionStorage.setItem(TOLD, text);
    console.warn(text);
    location.assign(addressWithProfile(next));
  }

  const cooled = (text) => banner(element, `${text} Raise it again under Effects, Frames a second.`);

  return watchFrames(renderer.getContext(), { stepDown, cooled });
}
