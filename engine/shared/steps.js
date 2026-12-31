export const STEP = 'studio:step';
export const RELOAD = 'studio:reload';
export const VISIT = 'studio:visit';
export const TOLD = 'studio:told';

export function loadingStep(name, done = 0, total = 0) {
  globalThis.dispatchEvent?.(new CustomEvent(STEP, { detail: { name, done, total } }));
}

export function onVisit(take) {
  globalThis.addEventListener?.(VISIT, (event) => {
    if (take(event.detail)) event.preventDefault();
  });
}
