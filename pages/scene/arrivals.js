import { ARRIVALS, onArrival } from '../../engine/shared/arrival.js';

export function showArrivals(box) {
  box.hidden = false;
  const said = ({ ms, MB, files, programs, graphicsMB, heapMB, longest }) => `${(ms / 1000).toFixed(1)} s  ${MB} MB in ${files}  ${programs} programs  graphics ${graphicsMB} MB  heap ${Math.round(heapMB)} MB${longest ? `  longest ${Math.round(longest.ms)} ms` : ''}`;
  onArrival((marks) => box.replaceChildren(...ARRIVALS.flatMap((name) => [
    Object.assign(document.createElement('dt'), { textContent: name }),
    Object.assign(document.createElement('dd'), { textContent: marks[name] ? said(marks[name]) : 'waiting' }),
  ])));
}
