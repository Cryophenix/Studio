import { outUrl } from '../../engine/shared/project.js';

const API = '/api/model-lab';

export async function reportFor(path, dropped = null) {
  if (dropped) {
    const response = await fetch(`${API}/drop?name=${encodeURIComponent(dropped.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(await dropped.arrayBuffer()) });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'the rig check of a dropped file needs studio dev');
    return response.json();
  }
  const asked = await fetch(`${API}/report?path=${encodeURIComponent(path)}`).catch(() => null);
  if (asked?.ok) return asked.json();
  const saved = await fetch(outUrl(`model-lab/${path}.json`)).catch(() => null);
  if (saved?.ok && saved.headers.get('content-type')?.includes('json')) return saved.json();
  throw new Error(`no rig report here: open the page through studio dev, or run studio rig report ${path} --save`);
}
