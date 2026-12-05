export const DEFAULT_READY = 'window.drawnFrames || window.propsReady';
const BARE = /^[A-Za-z_$][\w$]*$/;
const GONE = /^gone\s+(.+)$/s;
const CLASS = /^body\.([\w-]+)$/;

export function signalOf(spec) {
  if (typeof spec !== 'string' || !spec.trim()) throw new Error(`a signal is a word or expression, got ${JSON.stringify(spec)}`);
  const text = spec.trim();
  if (BARE.test(text)) return { kind: 'expression', value: `window.${text}`, said: `window.${text}` };
  if (CLASS.test(text)) return { kind: 'class', value: CLASS.exec(text)[1], said: `the body has the class ${CLASS.exec(text)[1]}` };
  if (GONE.test(text)) return { kind: 'gone', value: GONE.exec(text)[1].trim(), said: `nothing shows ${GONE.exec(text)[1].trim()}` };
  return { kind: 'expression', value: text, said: text };
}

export const signalsOf = (spec) => [spec ?? DEFAULT_READY].flat().map(signalOf);

export function failureOf(spec) {
  if (spec === undefined || spec === null) return null;
  if (typeof spec === 'string') return { when: signalsOf(spec), why: null };
  if (typeof spec !== 'object' || !spec.when) throw new Error('failed is a signal, or { when: <signal>, why: <selector whose text says why> }');
  return { when: signalsOf(spec.when), why: spec.why ?? null };
}

export const saidOf = (signals) => signals.map((signal) => signal.said).join(' and ');

export const SIGNALS_HOLD = (signals) => signals.every(({ kind, value }) => {
  if (kind === 'class') return Boolean(document.body?.classList.contains(value));
  if (kind === 'gone') {
    const found = document.querySelector(value);
    if (!found) return true;
    const style = getComputedStyle(found);
    return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0;
  }
  try {
    return Boolean((0, eval)(value));
  } catch {
    return false;
  }
});

export const WHY_FAILED = (selector) => (selector ? document.querySelector(selector)?.textContent?.trim() ?? '' : '');
