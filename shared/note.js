import './note.css';

const ROUTE = '/api/inbox';
const KEY = 'KeyN';
const TYPING = 'input, textarea, select, [contenteditable]';
const LONGEST_SIDE = 1920;
const LEAST_SIDE = 960;
const JPEG_QUALITY = 0.9;
const PEN = { width: 0.003, leastWidth: 4, halo: 1.9, ring: 0.016, colour: '#ff2a2a', haloColour: '#ffffff' };
const BOX = { shade: 'rgb(10 14 20 / .6)', line: '#ffffff', width: 0.002, leastWidth: 2, dash: 0.008 };
const CLICK_PIXELS = 6;
const LEAST_CROP_PIXELS = 16;
const TOAST_MS = 3200;
const SLOW_PICTURE_MS = 400;
const BACKDROP = 'var(--sky0, var(--bg, #8a94a3))';

const MARKUP = `
<canvas></canvas>
<p class="where"></p>
<textarea rows="2" placeholder="What should change? Drag a box on the picture to keep that part, then drag to mark what you mean. Enter sends, Esc drops the note."></textarea>
<div class="row">
  <span class="failed" role="alert"></span>
  <button type="button" class="crop" aria-pressed="true" title="On when the note opens: drag a box to keep only that part; a click, or Shift and drag, marks instead">Crop</button>
  <button type="button" class="whole" hidden>Whole picture</button>
  <button type="button" class="undo" hidden>Undo mark</button>
  <button type="button" class="send" title="Enter">Send to the inbox</button>
</div>`;

function resolvedColour(css) {
  const probe = document.createElement('i');
  probe.style.color = css;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function pictureOf(shot) {
  const picture = document.createElement('canvas');
  picture.width = shot.width;
  picture.height = shot.height;
  const ctx = picture.getContext('2d');
  ctx.fillStyle = resolvedColour(BACKDROP);
  ctx.fillRect(0, 0, picture.width, picture.height);
  ctx.drawImage(shot, 0, 0);
  return picture;
}

function centreOf(stroke) {
  const xs = stroke.map(([x]) => x), ys = stroke.map(([, y]) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

function boxOf([ax, ay], [bx, by]) {
  const x = Math.round(Math.min(ax, bx)), y = Math.round(Math.min(ay, by));
  return { x, y, w: Math.round(Math.max(ax, bx)) - x, h: Math.round(Math.max(ay, by)) - y };
}

const within = ({ x, y, w, h }, [px, py]) => px >= x && px <= x + w && py >= y && py <= y + h;
const clamped = (value, low, high) => Math.min(high, Math.max(low, value));
const share = (value) => Math.round(value * 1000) / 1000;

export function noteTaker({ page, snapshot, seen, onOpen = () => {} }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'note';
  dialog.innerHTML = MARKUP;
  const board = dialog.querySelector('canvas'), words = dialog.querySelector('textarea');
  const cropper = dialog.querySelector('.crop'), whole = dialog.querySelector('.whole');
  const undo = dialog.querySelector('.undo'), send = dialog.querySelector('.send'), failed = dialog.querySelector('.failed');
  const toast = document.createElement('div');
  toast.id = 'noteToast';
  toast.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.id = 'takeNote';
  button.type = 'button';
  button.textContent = 'Note';
  button.title = 'A picture of this view and your comment, sent to the inbox (N)';
  document.querySelector('.bar').append(button);
  document.body.append(dialog, toast);

  let picture = null, crop = null, context = null, strokes = [], drawing = null, boxing = null, armed = false;
  let busy = false, toastTimer = 0, lookingWith = null;

  const cropped = () => crop.w < picture.width || crop.h < picture.height;

  function paint() {
    const ctx = board.getContext('2d'), scale = board.width / crop.w, side = Math.max(board.width, board.height);
    const pen = Math.max(PEN.leastWidth, PEN.width * side);
    const placed = ([x, y]) => [(x - crop.x) * scale, (y - crop.y) * scale];
    ctx.setLineDash([]);
    ctx.drawImage(picture, crop.x, crop.y, crop.w, crop.h, 0, 0, board.width, board.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [colour, width] of [[PEN.haloColour, pen * PEN.halo], [PEN.colour, pen]]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      for (const stroke of strokes) {
        ctx.beginPath();
        if (stroke.length === 1) ctx.arc(...placed(stroke[0]), PEN.ring * side, 0, Math.PI * 2);
        else stroke.map(placed).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    }
    if (boxing) {
      const box = boxOf(placed(boxing.from), placed(boxing.to));
      ctx.fillStyle = BOX.shade;
      ctx.beginPath();
      ctx.rect(0, 0, board.width, board.height);
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill('evenodd');
      ctx.lineCap = 'butt';
      ctx.strokeStyle = BOX.line;
      ctx.lineWidth = Math.max(BOX.leastWidth, BOX.width * side);
      ctx.setLineDash([BOX.dash * side, BOX.dash * side]);
      ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
    undo.hidden = !strokes.length;
  }

  function arm(on) {
    armed = on;
    cropper.setAttribute('aria-pressed', String(on));
  }

  function frame(box) {
    crop = box;
    strokes = strokes.filter((stroke) => within(crop, centreOf(stroke)));
    const side = Math.max(crop.w, crop.h), scale = clamped(side, LEAST_SIDE, LONGEST_SIDE) / side;
    board.width = Math.round(crop.w * scale);
    board.height = Math.round(crop.h * scale);
    board.style.setProperty('--ratio', board.width / board.height);
    whole.hidden = !cropped();
    paint();
  }

  function onPicture(e) {
    const rect = board.getBoundingClientRect();
    return [
      clamped(crop.x + ((e.clientX - rect.left) / rect.width) * crop.w, crop.x, crop.x + crop.w),
      clamped(crop.y + ((e.clientY - rect.top) / rect.height) * crop.h, crop.y, crop.y + crop.h),
    ];
  }

  board.addEventListener('pointerdown', (e) => {
    board.setPointerCapture(e.pointerId);
    const at = onPicture(e);
    if (armed !== e.shiftKey) boxing = { from: at, to: at };
    else {
      drawing = { stroke: [at], from: [e.clientX, e.clientY], moved: false };
      strokes.push(drawing.stroke);
    }
    paint();
  });
  board.addEventListener('pointermove', (e) => {
    if (boxing) {
      boxing.to = onPicture(e);
      return paint();
    }
    if (!drawing) return;
    drawing.moved ||= Math.hypot(e.clientX - drawing.from[0], e.clientY - drawing.from[1]) > CLICK_PIXELS;
    if (!drawing.moved) return;
    drawing.stroke.push(onPicture(e));
    paint();
  });
  board.addEventListener('pointerup', () => {
    if (boxing) {
      const box = boxOf(boxing.from, boxing.to), shown = board.getBoundingClientRect().width / crop.w;
      boxing = null;
      arm(false);
      if (Math.min(box.w, box.h) * shown >= LEAST_CROP_PIXELS) frame(box);
      else {
        strokes.push([[box.x + box.w / 2, box.y + box.h / 2]]);
        paint();
      }
    }
    drawing = null;
    words.focus();
  });
  cropper.addEventListener('click', () => {
    arm(!armed);
    words.focus();
  });
  whole.addEventListener('click', () => {
    frame({ x: 0, y: 0, w: picture.width, h: picture.height });
    words.focus();
  });
  undo.addEventListener('click', () => {
    strokes.pop();
    paint();
    words.focus();
  });

  function say(text) {
    toast.textContent = text;
    toast.classList.add('shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('shown'), TOAST_MS);
  }

  async function open() {
    if (busy || dialog.open) return;
    busy = true;
    try {
      onOpen();
      lookingWith = document.pointerLockElement;
      document.exitPointerLock();
      const waiting = setTimeout(() => say('Taking the picture once the view has drawn…'), SLOW_PICTURE_MS);
      picture = pictureOf(await snapshot().finally(() => clearTimeout(waiting)));
      toast.classList.remove('shown');
      context = { ...seen(), url: location.href };
      strokes = [];
      boxing = null;
      arm(true);
      frame({ x: 0, y: 0, w: picture.width, h: picture.height });
      dialog.querySelector('.where').textContent = context.where;
      words.value = '';
      failed.textContent = '';
      dialog.showModal();
      words.focus();
    } finally {
      busy = false;
    }
  }

  async function sendNote() {
    const text = words.value.trim();
    if (busy || !text) return words.focus();
    busy = true;
    send.disabled = true;
    try {
      const marks = strokes.map(centreOf).map(([x, y]) => context.pointAt?.(x / picture.width, y / picture.height) ?? null);
      const kept = [crop.x / picture.width, crop.y / picture.height, (crop.x + crop.w) / picture.width, (crop.y + crop.h) / picture.height].map(share);
      const note = {
        text, page, where: context.where, ...context.facts, url: context.url, size: [picture.width, picture.height],
        ...(cropped() ? { crop: kept } : {}),
        ...(marks.length ? { marks } : {}),
        picture: board.toDataURL('image/jpeg', JPEG_QUALITY),
      };
      const response = await fetch(ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note) });
      const body = await response.json().catch(() => ({ error: `HTTP ${response.status}: the dev server (studio dev) takes the notes` }));
      if (!response.ok || body.error) throw new Error(body.error);
      dialog.close();
      say(`Note sent. ${body.waiting} waiting in the inbox.`);
    } catch (error) {
      failed.textContent = `Not sent: ${error.message}`;
    } finally {
      busy = false;
      send.disabled = false;
    }
  }

  send.addEventListener('click', sendNote);
  dialog.addEventListener('close', () => lookingWith?.requestPointerLock()?.catch(() => {}));
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    sendNote();
  });
  dialog.addEventListener('keyup', (e) => e.stopPropagation());
  button.addEventListener('click', open);
  window.addEventListener('keydown', (e) => {
    if (e.code !== KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.(TYPING)) return;
    e.preventDefault();
    open();
  });
}
