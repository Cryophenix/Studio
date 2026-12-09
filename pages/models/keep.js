const PREFIX = 'studio:models:';
const shot = navigator.webdriver;

export function kept(name, fallback) {
  if (shot) return fallback;
  try {
    const text = localStorage.getItem(PREFIX + name);
    return text === null ? fallback : JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function keep(name, value) {
  if (shot) return;
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    localStorage.removeItem(PREFIX + name);
  }
}

export function foldable(details, name, open) {
  const folds = kept('folds', {});
  details.open = folds[name] ?? open;
  details.addEventListener('toggle', () => keep('folds', { ...kept('folds', {}), [name]: details.open }));
  return details;
}
