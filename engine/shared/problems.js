export function problem(what, error = null) {
  console.warn(what, error ?? '');
  globalThis.window?.dispatchEvent(new CustomEvent('studio:problem', { detail: { what, why: error ? String(error.message ?? error) : '' } }));
}
