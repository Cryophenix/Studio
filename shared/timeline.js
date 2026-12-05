const COLOURS = { anticipation: '#8d97a6', wind_up_top: '#d4b062', strike: '#e08a3c', contact: '#e0503c', chain: '#7ea6e6', recovery: '#9aa6b8', end: '#ffffff', hold: '#6a7d9a', plant: '#4f8f6a', hand: '#7d5fa8', loop: '#d4b062' };
const SPAN_ROW = 14;
const LABEL_ROW = 11;
const LABEL_GAP = 3;

export function marksOnTimeline(marks, { offset = 0, rate = 1, until = Infinity } = {}) {
  const at = (seconds) => offset + seconds / rate;
  const ticks = [], bars = [];
  if (!marks) return { ticks, bars };
  for (const strike of marks.strikes ?? []) {
    for (const key of ['anticipation', 'wind_up_top', 'strike', 'contact', 'chain']) if (strike[key]) ticks.push({ at: at(strike[key].at), colour: COLOURS[key], label: key === 'contact' ? strike.limb.replace(/(Left|Right)/, (side) => side[0]) : '', tall: key === 'contact' });
    if (strike.recovery?.to) ticks.push({ at: at(strike.recovery.to.at), colour: COLOURS.recovery, label: '' });
  }
  for (const plant of marks.plants ?? []) bars.push({ from: at(plant.start.at), to: at(plant.end.at), row: plant.foot === 'left' ? 0 : 1, colour: COLOURS.plant });
  for (const plant of marks.hand_plants ?? []) bars.push({ from: at(plant.start.at), to: at(plant.end.at), row: plant.hand === 'left' ? 2 : 3, colour: COLOURS.hand });
  for (const [start, seconds] of marks.holds ?? []) bars.push({ from: at(start), to: at(start + seconds), row: 4, colour: COLOURS.hold });
  if (marks.seconds !== undefined) ticks.push({ at: at(marks.seconds), colour: COLOURS.end, label: 'end', tall: true });
  return { ticks: ticks.filter((tick) => tick.at <= until + 1e-6), bars: bars.map((bar) => ({ ...bar, to: Math.min(bar.to, until) })).filter((bar) => bar.from < until) };
}

export function drawTimeline(canvas, { length, now, ticks = [], bars = [], spans = [] }) {
  const ratio = devicePixelRatio || 1;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) Object.assign(canvas, { width: Math.round(width * ratio), height: Math.round(height * ratio) });
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  const x = (seconds) => (length > 0 ? (seconds / length) * width : 0);
  const style = getComputedStyle(canvas);
  g.font = '10px system-ui, sans-serif';
  for (const span of spans) {
    g.fillStyle = span.colour;
    g.fillRect(x(span.from), 0, Math.max(1, x(span.to) - x(span.from)), SPAN_ROW);
    g.fillStyle = '#fff';
    g.fillText(span.label ?? '', x(span.from) + 3, 10, Math.max(0, x(span.to) - x(span.from) - 4));
  }
  for (const bar of bars) {
    g.fillStyle = bar.colour;
    g.fillRect(x(bar.from), SPAN_ROW + 4 + bar.row * 5, Math.max(1, x(bar.to) - x(bar.from)), 3);
  }
  g.fillStyle = style.color || '#888';
  for (let second = 0; second <= length; second += length > 8 ? 1 : 0.5) {
    g.fillRect(x(second), height - 6, 1, 6);
    if (Number.isInteger(second)) g.fillText(`${second}s`, x(second) + 2, height - 2);
  }
  const topOf = (tick) => (tick.tall ? SPAN_ROW : SPAN_ROW + 28);
  for (const tick of ticks) {
    g.fillStyle = tick.colour;
    g.fillRect(x(tick.at) - 0.5, topOf(tick), 2, height - topOf(tick) - 8);
  }
  const placed = [];
  const labelled = ticks.filter((tick) => tick.label).sort((a, b) => Number(Boolean(b.tall)) - Number(Boolean(a.tall)) || a.at - b.at);
  for (const tick of labelled) {
    const wide = g.measureText(tick.label).width, at = x(tick.at);
    const left = at + LABEL_GAP + wide > width ? at - LABEL_GAP - wide : at + LABEL_GAP;
    for (let row = 0; topOf(tick) + LABEL_ROW * (row + 1) <= height - 8; row++) {
      const y = topOf(tick) + 9 + row * LABEL_ROW;
      if (placed.some((other) => other.y === y && left < other.right + LABEL_GAP && other.left < left + wide + LABEL_GAP)) continue;
      placed.push({ y, left, right: left + wide });
      g.fillStyle = tick.colour;
      g.fillText(tick.label, left, y);
      break;
    }
  }
  g.fillStyle = '#ffd678';
  g.fillRect(x(now) - 1, 0, 2, height);
}

export function timeAt(canvas, event, length) {
  const box = canvas.getBoundingClientRect();
  return Math.min(length, Math.max(0, ((event.clientX - box.left) / box.width) * length));
}

export function scrubbing(canvas, length, onTime) {
  let down = false;
  const move = (event) => down && onTime(timeAt(canvas, event, length()));
  canvas.addEventListener('pointerdown', (event) => {
    down = true;
    canvas.setPointerCapture(event.pointerId);
    move(event);
  });
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', () => { down = false; });
}
