export function joinQuery(...parts) {
  const words = new Map();
  for (const part of parts.filter(Boolean)) {
    for (const word of String(part).replace(/^\?/, '').split('&').filter(Boolean)) {
      const key = word.split('=')[0];
      words.delete(key);
      words.set(key, word);
    }
  }
  return [...words.values()].join('&');
}
