import { watchFrames } from '../../engine/render/guard.js';

const TOLD = 'studio-guard';

function banner(element, text) {
  element.querySelector('span').textContent = text;
  element.hidden = false;
}

export function guardFrames(gl, element, { off = false, label, lighter, where, timed }) {
  element.querySelector('button').addEventListener('click', () => { element.hidden = true; });
  const told = sessionStorage.getItem(TOLD);
  if (told) {
    sessionStorage.removeItem(TOLD);
    banner(element, told);
  }
  if (off) return { begin() {}, end() {} };

  function stepDown(why) {
    if (!lighter) {
      banner(element, `${why} in ${label}, the lightest: close other programs or make the window smaller.`);
      return;
    }
    const text = `${why} in ${label}: stepped down to ${lighter.label} to spare the computer. Pick ${label} again under ${where} to retry.`;
    sessionStorage.setItem(TOLD, text);
    console.warn(text);
    location.assign(lighter.address);
  }

  const cooled = (text) => banner(element, `${text} Raise it again under ${where}, Frames a second.`);

  return watchFrames(gl, { stepDown, cooled, timed });
}
