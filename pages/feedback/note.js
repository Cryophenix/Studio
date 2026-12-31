const HERE = import.meta.url;
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./note.css', HERE).href }));

const ROUTE = '/api/inbox';
const KEY = 'KeyN';
const HOOK = 'studioNote';
const TYPING = 'input, textarea, select, [contenteditable]';
const LONGEST_SIDE = 1920;
const LEAST_SIDE = 960;
const JPEG_QUALITY = 0.9;
const PEN = { width: 0.003, leastWidth: 4, halo: 1.9, ring: 0.016, colour: '#ff2a2a', haloColour: '#ffffff' };
const BOX = { shade: 'rgb(10 14 20 / .6)', line: '#ffffff', width: 0.002, leastWidth: 2, dash: 0.008 };
const CLICK_PIXELS = 6;
const LEAST_CROP_PIXELS = 16;
const LEAST_CANVAS_SHARE = 0.25;
const TOAST_MS = 3200;
const SLOW_PICTURE_MS = 400;
const BACKDROP = 'var(--sky0, var(--bg, #8a94a3))';
const OWN = '#note, #noteToast, #takeNote, script';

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

const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

function mainCanvas() {
  const shown = [...document.querySelectorAll('canvas')].filter((canvas) => !canvas.closest(OWN) && canvas.width && canvas.height).map((canvas) => {
    const { width, height } = canvas.getBoundingClientRect();
    return { canvas, area: width * height };
  });
  const [largest] = shown.sort((a, b) => b.area - a.area);
  return largest && largest.area >= LEAST_CANVAS_SHARE * innerWidth * innerHeight ? largest.canvas : null;
}

async function canvasSnapshot(canvas) {
  await nextFrame();
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext('2d').drawImage(canvas, 0, 0);
  return copy;
}

const inlined = new Map();

function dataUrlOf(url) {
  if (!inlined.has(url)) {
    inlined.set(url, fetch(url).then((response) => response.blob()).then((blob) => new Promise((done) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = () => done('');
      reader.readAsDataURL(blob);
    })).catch(() => ''));
  }
  return inlined.get(url);
}

async function withPictures(css, base = location.href) {
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map(([, url]) => url).filter((url) => !url.startsWith('data:'));
  for (const url of new Set(urls)) css = css.replaceAll(`url("${url}")`, `url("${await dataUrlOf(new URL(url, base).href)}")`);
  return css;
}

function rulesOf(sheet) {
  try {
    return [...sheet.cssRules];
  } catch {
    return [];
  }
}

async function pageFonts() {
  const faces = [...document.styleSheets].flatMap((sheet) => rulesOf(sheet).filter((rule) => rule instanceof CSSFontFaceRule).map((rule) => withPictures(rule.cssText, sheet.href ?? location.href)));
  const style = document.createElement('style');
  style.textContent = (await Promise.all(faces)).join('\n');
  return style;
}

async function frozenCopy(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.cloneNode(false);
  if (node.nodeType !== Node.ELEMENT_NODE || node.matches(OWN)) return null;
  const style = getComputedStyle(node);
  if (style.display === 'none') return null;
  const copy = node instanceof HTMLCanvasElement ? document.createElement('img') : node.cloneNode(false);
  if (node instanceof HTMLCanvasElement) copy.src = node.toDataURL();
  else if (node instanceof HTMLImageElement && node.currentSrc) copy.src = await dataUrlOf(node.currentSrc);
  copy.removeAttribute('class');
  copy.setAttribute('style', await withPictures(`${[...style].map((name) => `${name}:${style.getPropertyValue(name)}`).join(';')};animation:none;transition:none`));
  for (const child of await Promise.all([...node.childNodes].map(frozenCopy))) if (child) copy.append(child);
  return copy;
}

async function pageSnapshot() {
  const width = innerWidth, height = innerHeight, scale = devicePixelRatio;
  const body = await frozenCopy(document.body);
  if (scrollX || scrollY) body.style.translate = `${-scrollX}px ${-scrollY}px`;
  const html = document.documentElement.cloneNode(false);
  html.setAttribute('style', `width:${width}px;height:${height}px;overflow:hidden;background:${getComputedStyle(document.documentElement).backgroundColor}`);
  html.append(await pageFonts(), body);
  const markup = new XMLSerializer().serializeToString(html);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const copy = document.createElement('canvas');
  copy.width = Math.round(width * scale);
  copy.height = Math.round(height * scale);
  const ctx = copy.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, copy.width, copy.height);
  ctx.drawImage(image, 0, 0, copy.width, copy.height);
  return copy;
}

function snapshotOfPage() {
  const canvas = mainCanvas();
  return canvas ? canvasSnapshot(canvas) : pageSnapshot();
}

const pageName = () => location.pathname.replace(/index\.html$/, '').replace(/^\/+|\/+$/g, '') || 'start';
const seenOnPage = () => ({ where: document.title || pageName() });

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

function noteTaker() {
  const dialog = document.createElement('dialog');
  dialog.id = 'note';
  dialog.innerHTML = MARKUP;
  const board = dialog.querySelector('canvas'), words = dialog.querySelector('textarea');
  const cropper = dialog.querySelector('.crop'), whole = dialog.querySelector('.whole');
  const undo = dialog.querySelector('.undo'), send = dialog.querySelector('.send'), failed = dialog.querySelector('.failed');
  const toast = document.createElement('div');
  toast.id = 'noteToast';
  toast.setAttribute('role', 'status');
  document.body.append(dialog, toast);
  const bar = document.querySelector('.bar') ?? document.querySelector('.top');
  if (bar) {
    const button = document.createElement('button');
    button.id = 'takeNote';
    button.type = 'button';
    button.textContent = 'Note';
    button.title = 'A picture of this view and your comment, sent to the inbox (N)';
    button.addEventListener('click', open);
    bar.append(button);
  }

  let picture = null, crop = null, context = null, page = null, strokes = [], drawing = null, boxing = null, armed = false;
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
      const hook = window[HOOK] ?? {};
      hook.letGo?.();
      lookingWith = document.pointerLockElement;
      document.exitPointerLock?.();
      const waiting = setTimeout(() => say('Taking the picture once the view has drawn…'), SLOW_PICTURE_MS);
      picture = pictureOf(await (hook.snapshot ?? snapshotOfPage)().finally(() => clearTimeout(waiting)));
      toast.classList.remove('shown');
      page = hook.page ?? pageName();
      context = { ...(hook.seen ?? seenOnPage)(), url: location.href };
      strokes = [];
      boxing = null;
      arm(true);
      frame({ x: 0, y: 0, w: picture.width, h: picture.height });
      dialog.querySelector('.where').textContent = context.where;
      words.value = '';
      failed.textContent = '';
      dialog.showModal();
      words.focus();
    } catch (error) {
      say(`No note: ${error.message}`);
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
      const marks = context.pointAt ? await Promise.all(strokes.map(centreOf).map(async ([x, y]) => (await context.pointAt(x / picture.width, y / picture.height)) ?? null)) : [];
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
  window.addEventListener('keydown', (e) => {
    if (e.code !== KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.(TYPING)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open();
  }, { capture: true });
}

noteTaker();
