const announce = (event, detail) => globalThis.window?.dispatchEvent(new CustomEvent(event, { detail }));

export function problem(what, error = null) {
  console.warn(what, error ?? '');
  announce('studio:problem', { what, why: error ? String(error.message ?? error) : '' });
}

export const progress = (text) => announce('studio:progress', text);
