const STAGED = 'staged';
const STAGE_KEYS = ['profile', 'fx', STAGED];

export function stageWords(stage) {
  if (!stage) return [];
  return [...(stage.profile ? [['profile', stage.profile]] : []), ...(stage.fx?.length ? [['fx', [stage.fx].flat().join(',')]] : [])];
}

export function stagedQuery(params, stage) {
  const next = new URLSearchParams(params);
  for (const key of (next.get(STAGED) ?? '').split(',').filter(Boolean)) next.delete(key);
  next.delete(STAGED);
  const words = stageWords(stage);
  for (const [key, value] of words) next.set(key, value);
  if (words.length) next.set(STAGED, words.map(([key]) => key).join(','));
  return next;
}

export function stagedAddress(href, id, stage) {
  const url = new URL(href);
  const asked = new URLSearchParams(url.searchParams);
  asked.set('id', id);
  const next = stagedQuery(asked, stage);
  const same = (params) => STAGE_KEYS.map((key) => params.get(key)).join('|');
  if (same(next) === same(url.searchParams)) return null;
  url.search = String(next);
  return url.href;
}
