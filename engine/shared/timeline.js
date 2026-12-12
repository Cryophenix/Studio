const COLOURS = { anticipation: '#8d97a6', wind_up_top: '#d4b062', strike: '#e08a3c', contact: '#e0503c', chain: '#7ea6e6', recovery: '#9aa6b8', end: '#ffffff', hold: '#6a7d9a', plant: '#4f8f6a', hand: '#7d5fa8', loop: '#d4b062' };
const WORDS = { anticipation: 'anticipation', wind_up_top: 'wind-up', strike: 'strike', contact: 'contact', chain: 'chain', recovery: 'recovered' };
const BAR_LANES = ['Left foot', 'Right foot', 'Left hand', 'Right hand', 'Hold'];
const SPAN_ROW = 14;
const LABEL_ROW = 11;
const LABEL_GAP = 3;
export const LANE_GUTTER = 76;
const LANE = 16;
const WORD_ROW = 14;
const WORD_GAP = 5;
const SCALE_ROW = 20;
const SPAN_LANE = 16;
const STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];
const STEP_PIXELS = 64;
const END_CLEAR = 8;
const FAINT = 0.35;
const LANE_FONT = '500 10.5px Inter, system-ui, sans-serif';
const LANE_LINE = '#1B1F26';
const LANE_GROUND = '#111318';
const PLAYHEAD = '#ffd678';

const limbWords = (limb) => limb.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

export function marksOnTimeline(marks, { offset = 0, rate = 1, until = Infinity } = {}) {
  const at = (seconds) => offset + seconds / rate;
  const ticks = [], bars = [];
  if (!marks) return { ticks, bars };
  for (const strike of marks.strikes ?? []) {
    for (const key of ['anticipation', 'wind_up_top', 'strike', 'contact', 'chain']) if (strike[key]) ticks.push({ at: at(strike[key].at), colour: COLOURS[key], label: key === 'contact' ? strike.limb.replace(/(Left|Right)/, (side) => side[0]) : '', name: key === 'contact' ? `contact, ${limbWords(strike.limb)}` : WORDS[key], lane: 'blow', tall: key === 'contact' });
    if (strike.recovery?.to) ticks.push({ at: at(strike.recovery.to.at), colour: COLOURS.recovery, label: '', name: WORDS.recovery, lane: 'blow' });
  }
  for (const plant of marks.plants ?? []) bars.push({ from: at(plant.start.at), to: at(plant.end.at), row: plant.foot === 'left' ? 0 : 1, colour: COLOURS.plant });
  for (const plant of marks.hand_plants ?? []) bars.push({ from: at(plant.start.at), to: at(plant.end.at), row: plant.hand === 'left' ? 2 : 3, colour: COLOURS.hand });
  for (const [start, seconds] of marks.holds ?? []) bars.push({ from: at(start), to: at(start + seconds), row: 4, colour: COLOURS.hold });
  if (marks.seconds !== undefined) ticks.push({ at: at(marks.seconds), colour: COLOURS.end, label: 'end', name: 'end', lane: 'scale', tall: true });
  return { ticks: ticks.filter((tick) => tick.at <= until + 1e-6), bars: bars.map((bar) => ({ ...bar, to: Math.min(bar.to, until) })).filter((bar) => bar.from < until) };
}

function fitted(canvas) {
  const ratio = devicePixelRatio || 1;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) Object.assign(canvas, { width: Math.round(width * ratio), height: Math.round(height * ratio) });
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width, height };
}

export function lanesKept(clips) {
  const rows = [(marks) => marks.plants?.some((plant) => plant.foot === 'left'), (marks) => marks.plants?.some((plant) => plant.foot !== 'left'), (marks) => marks.hand_plants?.some((plant) => plant.hand === 'left'), (marks) => marks.hand_plants?.some((plant) => plant.hand !== 'left'), (marks) => marks.holds?.length];
  return { blow: clips.some((marks) => marks.strikes?.length), rows: rows.map((has, row) => (clips.some(has) ? row : -1)).filter((row) => row >= 0), tall: 0 };
}

export function drawLanes(canvas, { length, now, ticks = [], bars = [], spans = [], kept = { blow: false, rows: [], tall: 0 } }) {
  const { g, width, height } = fitted(canvas);
  const track = Math.max(1, width - LANE_GUTTER);
  const x = (seconds) => LANE_GUTTER + (length > 0 ? (seconds / length) * track : 0);
  const soft = getComputedStyle(canvas).color || '#888';
  g.font = LANE_FONT;
  g.textBaseline = 'middle';
  const words = [];
  for (const tick of ticks.filter((one) => one.lane === 'blow').sort((a, b) => a.at - b.at)) {
    const wide = g.measureText(tick.name).width, at = x(tick.at);
    const left = at + WORD_GAP + wide > width ? at - WORD_GAP - wide : at + WORD_GAP;
    let row = 0;
    while (words.some((other) => other.row === row && left < other.right + WORD_GAP * 2 && other.left < left + wide + WORD_GAP * 2)) row++;
    words.push({ tick, row, left, right: left + wide, at });
  }
  const lanes = [];
  let y = 0;
  const lane = (label, tall) => {
    lanes.push({ label, top: y, tall });
    y += tall;
    return lanes.at(-1);
  };
  const spanLane = spans.length > 1 ? lane('Clip', SPAN_LANE) : null;
  const blowLane = words.length || kept.blow ? lane('Blow', Math.max(1, ...words.map((word) => word.row + 1)) * WORD_ROW + 4) : null;
  const barLanes = BAR_LANES.map((label, row) => (kept.rows.includes(row) || bars.some((bar) => bar.row === row) ? lane(label, LANE) : null));
  y = Math.max(y, kept.tall - SCALE_ROW);
  const scale = lane('', SCALE_ROW);
  g.fillStyle = LANE_LINE;
  for (const one of lanes) g.fillRect(0, one.top + one.tall - 1, width, 1);
  g.fillRect(LANE_GUTTER - 1, 0, 1, scale.top);
  g.fillStyle = soft;
  for (const one of lanes) g.fillText(one.label, 10, one.top + one.tall / 2);
  if (spanLane) for (const span of spans) {
    g.fillStyle = span.colour;
    g.fillRect(x(span.from), spanLane.top + 1, Math.max(1, x(span.to) - x(span.from)), SPAN_LANE - 3);
    g.fillStyle = '#fff';
    g.fillText(span.label ?? '', x(span.from) + 4, spanLane.top + SPAN_LANE / 2, Math.max(0, x(span.to) - x(span.from) - 6));
  }
  for (const bar of bars) {
    const at = barLanes[bar.row];
    if (!at) continue;
    g.fillStyle = bar.colour;
    g.beginPath();
    g.roundRect(x(bar.from), at.top + 4, Math.max(2, x(bar.to) - x(bar.from)), LANE - 9, 2);
    g.fill();
  }
  const rowTop = (word) => blowLane.top + 2 + word.row * WORD_ROW;
  g.globalAlpha = FAINT;
  for (const word of words) {
    g.fillStyle = word.tick.colour;
    g.fillRect(word.at - 1, blowLane.top + 2, 2, blowLane.tall - 5);
  }
  g.globalAlpha = 1;
  for (const word of words) {
    g.fillStyle = LANE_GROUND;
    g.fillRect(word.left - 2, rowTop(word), word.right - word.left + 4, WORD_ROW);
  }
  for (const word of words) {
    g.fillStyle = word.tick.colour;
    g.fillRect(word.at - 1, rowTop(word), 2, WORD_ROW);
    g.fillText(word.tick.name, word.left, rowTop(word) + WORD_ROW / 2);
  }
  const ends = ticks.filter((tick) => tick.lane === 'scale').map((tick) => {
    const text = `${Number(tick.at.toFixed(2))} s ${tick.name}`, wide = g.measureText(text).width, at = x(tick.at);
    return { tick, at, text, left: at + WORD_GAP + wide > width ? at - WORD_GAP - wide : at + WORD_GAP, wide };
  });
  const step = STEPS.find((one) => length > 0 && (one / length) * track >= STEP_PIXELS) ?? STEPS.at(-1);
  g.fillStyle = soft;
  for (let k = 0; k * step <= length + 1e-6; k++) {
    const at = x(k * step), text = k ? String(Number((k * step).toFixed(2))) : '0 s', right = at + 4 + g.measureText(text).width;
    g.fillRect(at, scale.top, 1, 5);
    if (right > width || ends.some((end) => at < end.left + end.wide + END_CLEAR && end.left - END_CLEAR < right)) continue;
    g.fillText(text, at + 4, scale.top + SCALE_ROW / 2 + 1);
  }
  for (const end of ends) {
    g.fillStyle = end.tick.colour;
    g.fillRect(end.at - 1, scale.top, 2, SCALE_ROW - 2);
    g.fillText(end.text, end.left, scale.top + SCALE_ROW / 2 + 1);
  }
  const head = x(Math.min(now, length));
  g.fillStyle = PLAYHEAD;
  g.fillRect(head - 1, 0, 2, Math.max(height, y));
  g.beginPath();
  g.moveTo(head - 5, 0);
  g.lineTo(head + 5, 0);
  g.lineTo(head, 6);
  g.fill();
  g.textBaseline = 'alphabetic';
  kept.tall = y;
  return y;
}

export function drawTimeline(canvas, { length, now, ticks = [], bars = [], spans = [] }) {
  const { g, width, height } = fitted(canvas);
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

export function timeAt(canvas, event, length, gutter = 0) {
  const box = canvas.getBoundingClientRect();
  return Math.min(length, Math.max(0, ((event.clientX - box.left - gutter) / Math.max(1, box.width - gutter)) * length));
}

export function scrubbing(canvas, length, onTime, gutter = 0) {
  let down = false;
  const move = (event) => down && onTime(timeAt(canvas, event, length(), gutter));
  canvas.addEventListener('pointerdown', (event) => {
    down = true;
    canvas.setPointerCapture(event.pointerId);
    move(event);
  });
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', () => { down = false; });
}
