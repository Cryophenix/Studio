import FILES from 'virtual:studio-files/{studies}/**/*.json';
import { PLACES, projectUrl } from '../../engine/shared/project.js';
import { DEFAULT_TRACKS } from './format.js';

const inStudy = (name, path) => FILES[`${PLACES.studies}/${name}/${path}`];
const studyNames = () => [...new Set(Object.keys(FILES).map((key) => key.slice(PLACES.studies.length + 1).split('/')).filter((parts) => parts[1] === 'study.json').map((parts) => parts[0]))].sort();
const takesOf = (name) => Object.keys(FILES).filter((key) => key.startsWith(`${PLACES.studies}/${name}/timeline/`)).map((key) => FILES[key].take).sort();
const fresh = (name, path) => fetch(projectUrl(`${PLACES.studies}/${name}/${path}`), { cache: 'no-store' }).then((response) => (response.ok && response.headers.get('Content-Type')?.includes('json') ? response.json() : null), () => null);

export function listStudies() {
  return studyNames().map((name) => {
    const study = inStudy(name, 'study.json');
    return {
      name,
      title: study.title ?? name,
      note: study.note ?? '',
      takes: takesOf(name).map((take) => ({ file: take, facts: inStudy(name, `timeline/${take}.json`).facts, items: inStudy(name, `timeline/${take}.json`).items.length, proposals: inStudy(name, `proposals/${take}.json`)?.proposals.length ?? 0 })),
    };
  });
}

export async function openStudy(name, asked) {
  const study = await fresh(name, 'study.json');
  if (!study) throw new Error(`no study "${name}" in ${PLACES.studies}`);
  const takes = {};
  for (const take of [...new Set([...takesOf(name), ...(asked ? [asked] : [])])]) {
    const timeline = await fresh(name, `timeline/${encodeURIComponent(take)}.json`);
    if (timeline) takes[take] = { ...timeline, ...((await fresh(name, `proposals/${encodeURIComponent(take)}.json`)) ?? { proposals: [] }), stage: await fresh(name, `stage/${encodeURIComponent(take)}.json`) };
  }
  return { name, study, tracks: (await fresh(name, 'tracks.json'))?.tracks ?? DEFAULT_TRACKS, takes };
}
