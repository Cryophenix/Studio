(function () {
  const vscode = acquireVsCodeApi();
  const DOCUMENT = '*document*';
  const state = Object.assign({ page: null, search: '', history: [], tree: {}, mode: 'read', unfolded: {}, drawers: {}, filters: {} }, vscode.getState() || {});
  const picturesBase = document.body.dataset.pictures;
  const search = document.getElementById('search');
  const tree = document.getElementById('tree');
  const pageBox = document.getElementById('page');
  const linkedBox = document.getElementById('linked');
  const where = document.getElementById('where');
  const errorBox = document.getElementById('error');
  const backButton = document.getElementById('back');
  const hoverCard = document.createElement('div');
  hoverCard.id = 'hovercard';
  hoverCard.hidden = true;
  document.body.append(hoverCard);
  let pages = [];
  let icons = {};
  let home = 'README.md';
  let indexName = 'README.md';
  let wikiFolder = 'wiki';
  let infos = new Map();
  let renderFile = null;
  let idPrefix = '';
  let usedIds = new Map();

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function save() {
    vscode.setState(state);
  }

  function slug(words) {
    return words.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function folderOf(file) {
    const cut = file.lastIndexOf('/');
    return cut < 0 ? '' : file.slice(0, cut);
  }

  function resolve(from, target) {
    const parts = (target.startsWith('/') ? [] : folderOf(from).split('/').filter(Boolean));
    for (const part of target.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  }

  function findPage(file) {
    return pages.find((p) => p.file === file) || null;
  }

  function pageFor(from, target) {
    const file = resolve(from, target);
    const folder = file.replace(/\/$/, '');
    return findPage(file) || (folder ? findPage(folder + '/' + indexName) : findPage('README.md')) || null;
  }

  function startRender(file, prefix) {
    renderFile = file;
    idPrefix = prefix || '';
    usedIds = new Map();
  }

  function headingId(text) {
    const base = slug(text) || 'section';
    const count = usedIds.get(base) || 0;
    usedIds.set(base, count + 1);
    return idPrefix + (count ? base + '-' + count : base);
  }

  function idFor(file, anchor) {
    return (state.page === DOCUMENT ? file + ':' : '') + anchor;
  }

  function setPart(part, on) {
    part.classList.toggle('folded', !on);
    if (part.dataset.key) state.unfolded[part.dataset.key] = on;
    save();
  }

  function setDrawer(drawer, on) {
    drawer.hidden = !on;
    if (drawer.chip) drawer.chip.classList.toggle('on', on);
    if (drawer.dataset.key) state.drawers[drawer.dataset.key] = on;
    save();
  }

  function reveal(id) {
    const target = document.getElementById(id);
    if (!target) return false;
    for (let node = target; node && node !== pageBox; node = node.parentElement) {
      if (node.classList.contains('part') && node.classList.contains('folded')) setPart(node, true);
      if (node.classList.contains('drawer') && node.hidden) setDrawer(node, true);
    }
    target.scrollIntoView();
    return true;
  }

  function go(file, anchor, keepHistory) {
    if (!keepHistory && state.page && state.page !== file) state.history.push(state.page);
    state.page = file;
    state.search = '';
    search.value = '';
    save();
    render();
    if (!(anchor && reveal(idFor(file, anchor)))) window.scrollTo(0, 0);
  }

  function back() {
    const file = state.history.pop();
    if (file) go(file, null, true);
  }

  function follow(href, from) {
    if (/^[a-z]+:/i.test(href)) return vscode.postMessage({ type: 'web', href });
    const [target, anchor] = href.split('#');
    if (!target) {
      if (anchor) reveal(idFor(from, anchor));
      return;
    }
    const page = target.toLowerCase().endsWith('.md') || target.endsWith('/') ? pageFor(from, target) : null;
    if (page) {
      if (state.page === DOCUMENT && documentFiles().has(page.file)) {
        if (!reveal(idFor(page.file, anchor || ''))) reveal(page.file + ':');
        return;
      }
      return go(page.file, anchor);
    }
    vscode.postMessage({ type: 'edit', file: (folderOf(from) ? folderOf(from) + '/' : '') + target });
  }

  function linkNode(text, href) {
    const from = renderFile;
    const node = el('a');
    node.href = '#';
    if (typeof text === 'string') node.textContent = text;
    else node.append(...text);
    const local = !/^[a-z]+:/i.test(href) && href.split('#')[0];
    const target = local && (local.toLowerCase().endsWith('.md') || local.endsWith('/')) ? pageFor(from, local) : null;
    if (target) node.dataset.file = target.file;
    else if (local && (local.toLowerCase().endsWith('.md') || local.endsWith('/'))) node.className = 'missing';
    if (!target || !isElement(target)) node.title = href;
    node.addEventListener('click', (event) => { event.preventDefault(); follow(href, from); });
    return node;
  }

  const INLINE = /\s*\(the user,\s*(?<mark>[^)]*)\)(?<dot>\.?)|`(?<code>[^`]+)`|!\[(?<alt>[^\]]*)\]\((?<src>[^)\s]+)\)|\[(?<label>[^\]]+)\]\((?<href>[^)\s]+)\)|\*\*(?<strong>.+?)\*\*|(?<![\w*])\*(?!\s)(?<em>.+?)\*(?!\w)|(?<!\w)_(?!\s)(?<em2>.+?)_(?!\w)|(?<url>https?:\/\/[^\s)]+)/g;

  function inline(text) {
    const nodes = [];
    let last = 0;
    for (const match of text.matchAll(INLINE)) {
      const g = match.groups;
      if (match.index > last) nodes.push(document.createTextNode(text.slice(last, match.index)));
      if (g.mark !== undefined) {
        if (g.dot && !text.slice(0, match.index).endsWith('.')) nodes.push(document.createTextNode('.'));
        const mark = el('span', 'mark', 'the user · ' + g.mark.trim());
        mark.title = 'Decided by the user, ' + g.mark.trim();
        nodes.push(mark);
      } else if (g.code !== undefined) nodes.push(el('code', '', g.code));
      else if (g.src !== undefined) {
        const image = el('img');
        image.alt = g.alt;
        image.src = /^[a-z]+:/i.test(g.src) ? g.src : picturesBase + '/' + resolve(wikiFolder + '/' + renderFile, g.src);
        image.title = g.alt;
        const from = renderFile;
        image.addEventListener('click', () => vscode.postMessage({ type: 'edit', file: (folderOf(from) ? folderOf(from) + '/' : '') + g.src }));
        nodes.push(image);
      } else if (g.href !== undefined) nodes.push(linkNode(inline(g.label), g.href));
      else if (g.strong !== undefined) nodes.push(wrap('strong', g.strong));
      else if (g.em !== undefined || g.em2 !== undefined) nodes.push(wrap('em', g.em ?? g.em2));
      else if (g.url !== undefined) nodes.push(linkNode(g.url, g.url));
      last = match.index + match[0].length;
    }
    if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
    return nodes;
  }

  function split(text) {
    const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!m) return { meta: {}, body: text };
    const meta = {};
    for (const line of m[1].split('\n')) {
      const at = line.indexOf(':');
      if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return { meta, body: m[2] };
  }

  function rootPicture(file) {
    const image = el('img');
    image.src = picturesBase + '/' + file;
    image.title = file;
    image.decoding = 'async';
    image.addEventListener('click', () => vscode.postMessage({ type: 'open', file }));
    return image;
  }

  function copyButton(text) {
    const button = el('button', 'copy', 'Copy');
    button.title = 'Copy to the clipboard';
    button.addEventListener('click', () => {
      vscode.postMessage({ type: 'copy', text });
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = 'Copy'; }, 1200);
    });
    return button;
  }

  const TOOL_NAMES = { image: 'Picture', model: 'Model', sound: 'Sound' };

  function makeCard(head, lines, made) {
    const [tool, out = ''] = head.trim().split(/\s+/);
    let at = 0;
    const settings = [];
    while (at < lines.length && lines[at].trim()) {
      const cut = lines[at].indexOf(':');
      settings.push([lines[at].slice(0, cut).trim(), lines[at].slice(cut + 1).trim()]);
      at++;
    }
    const prompt = lines.slice(at).join('\n').trim();
    const done = made.includes(out);
    const card = el('div', 'make' + (done ? ' made' : ''));
    const top = el('div', 'make-head');
    top.append(el('span', 'tool', TOOL_NAMES[tool] || tool), el('code', '', out), el('span', 'state', done ? 'made' : 'to make'));
    if (done && /\.(png|webp|jpe?g)$/i.test(out)) top.append(rootPicture(out));
    card.append(top);
    const refs = settings.filter(([key]) => key === 'ref' || key === 'from');
    const rest = settings.filter(([key]) => key !== 'ref' && key !== 'from');
    if (rest.length) card.append(el('div', 'settings', rest.map(([key, value]) => key + ': ' + value).join(' · ')));
    if (refs.length) {
      const box = el('div', 'refs');
      refs.forEach(([key, value], i) => {
        const item = el('figure');
        item.append(/\.(png|webp|jpe?g)$/i.test(value) ? rootPicture(value) : el('code', '', value), el('figcaption', '', (key === 'ref' ? 'reference ' + (i + 1) : 'from') + ': ' + value));
        box.append(item);
      });
      card.append(box);
    }
    const pre = el('pre');
    pre.append(el('code', '', prompt));
    card.append(copyButton(prompt), pre);
    return card;
  }

  function wrap(tag, text) {
    const node = el(tag);
    node.append(...inline(text));
    return node;
  }

  const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

  function cells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  }

  function list(lines, start) {
    const first = lines[start].match(LIST_ITEM);
    const indent = first[1].length;
    const root = el(/\d/.test(first[2]) ? 'ol' : 'ul');
    let i = start;
    let item = null;
    while (i < lines.length) {
      const line = lines[i];
      const match = line.match(LIST_ITEM);
      if (match && match[1].length === indent) {
        item = el('li');
        const task = match[3].match(/^\[( |x)\]\s+(.*)$/i);
        if (task) {
          const box = el('input');
          box.type = 'checkbox';
          box.checked = task[1] !== ' ';
          box.disabled = true;
          if (!box.checked) item.className = 'question';
          item.append(box, ...inline(task[2]));
        } else item.append(...inline(match[3]));
        root.append(item);
        i++;
      } else if (match && match[1].length > indent && item) {
        const [inner, next] = list(lines, i);
        item.append(inner);
        i = next;
      } else if (!match && line.trim() && /^\s+/.test(line) && item) {
        item.append(document.createTextNode(' '), ...inline(line.trim()));
        i++;
      } else break;
    }
    return [root, i];
  }

  function blocks(text, made = []) {
    const out = document.createDocumentFragment();
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^\s*(```|~~~)(.*)$/);
      if (fence) {
        const code = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
        i++;
        const info = fence[2].trim();
        if (info.startsWith('make ')) {
          out.append(makeCard(info.slice(5), code, made));
          continue;
        }
        const pre = el('pre', 'copyable');
        pre.append(copyButton(code.join('\n')), el('code', '', code.join('\n')));
        out.append(pre);
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (heading) {
        const node = wrap('h' + heading[1].length, heading[2]);
        node.id = headingId(heading[2]);
        out.append(node);
        i++;
        continue;
      }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        out.append(el('hr'));
        i++;
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
        const table = el('table');
        const head = el('tr');
        cells(line).forEach((cell) => head.append(wrap('th', cell)));
        table.append(head);
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const row = el('tr');
          cells(lines[i]).forEach((cell) => row.append(wrap('td', cell)));
          table.append(row);
          i++;
        }
        const scroll = el('div', 'table');
        scroll.append(table);
        out.append(scroll);
        continue;
      }
      if (/^\s*>/.test(line)) {
        const quoted = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*>\s?/, ''));
        const quote = el('blockquote');
        quote.append(blocks(quoted.join('\n'), made));
        out.append(quote);
        continue;
      }
      if (LIST_ITEM.test(line)) {
        const [node, next] = list(lines, i);
        out.append(node);
        i = next;
        continue;
      }
      if (!line.trim()) {
        i++;
        continue;
      }
      const words = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*(```|~~~|>))/.test(lines[i]) && !LIST_ITEM.test(lines[i])) words.push(lines[i++].trim());
      out.append(wrap('p', words.join(' ')));
    }
    return out;
  }

  const IN_NAMES = { slice: 'in the slice', game: 'full game', maybe: 'proposed', aside: 'set aside', dropped: 'dropped' };
  const IN_ORDER = ['slice', 'game', 'maybe', 'aside', 'dropped'];
  const OUT_RANK = { aside: 1, dropped: 2 };

  function outRank(inf) {
    return OUT_RANK[inf.meta.in] || 0;
  }

  function isAside(inf) {
    return inf.meta.in === 'aside';
  }

  function statusChip(status) {
    return el('span', 'chip in-' + status, IN_NAMES[status] || status);
  }

  function sectionsOf(body) {
    const pre = [];
    const sections = [];
    let current = null;
    let fence = null;
    for (const line of body.split('\n')) {
      const mark = line.match(/^\s*(```|~~~)/);
      if (mark) {
        if (!fence) fence = mark[1];
        else if (line.trim().startsWith(fence)) fence = null;
      } else if (!fence) {
        const heading = line.match(/^##\s+(.*?)\s*#*\s*$/);
        if (heading) {
          current = { title: heading[1], lines: [] };
          sections.push(current);
          continue;
        }
      }
      (current ? current.lines : pre).push(line);
    }
    for (const section of sections) {
      section.text = section.lines.join('\n').replace(/^\n+|\n+$/g, '');
      section.kind = /^decided\b/i.test(section.title) ? 'decided' : /^open\b/i.test(section.title) ? 'open' : /^make\b/i.test(section.title) ? 'make' : 'other';
    }
    return { pre: pre.join('\n'), sections };
  }

  function preParts(pre) {
    const lines = pre.split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    let title = null;
    if (i < lines.length && /^#\s/.test(lines[i])) {
      title = lines[i].replace(/^#\s+/, '').replace(/\s*#*\s*$/, '');
      i++;
    }
    while (i < lines.length && !lines[i].trim()) i++;
    const lede = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*(```|~~~|>|\|))/.test(lines[i]) && !LIST_ITEM.test(lines[i])) lede.push(lines[i++].trim());
    return { title, lede: lede.join(' '), rest: lines.slice(i).join('\n').replace(/^\n+|\n+$/g, '') };
  }

  function countOpen(text) {
    const lines = text.split('\n');
    const boxes = lines.filter((line) => /^\s*[-*] \[ \] /.test(line)).length;
    return boxes || lines.filter((line) => /^[-*+]\s/.test(line)).length;
  }

  function countMake(text) {
    return (text.match(/^```make\s/gm) || []).length;
  }

  function folderPages(folder) {
    return pages.filter((p) => folderOf(p.file) === folder && p.file !== folder + '/' + indexName);
  }

  function info(page) {
    let inf = infos.get(page.file);
    if (inf) return inf;
    const { meta, body } = split(page.text);
    const { pre, sections } = sectionsOf(body);
    const parts = preParts(pre);
    const opens = sections.filter((s) => s.kind === 'open');
    const makes = sections.filter((s) => s.kind === 'make');
    const open = opens.reduce((sum, s) => sum + countOpen(s.text), 0);
    const make = makes.reduce((sum, s) => sum + countMake(s.text), 0);
    const made = (page.made || []).length;
    const rest = sections.filter((s) => s.kind !== 'open' && s.kind !== 'make');
    let kind = 'plain';
    if (page.file === 'README.md') kind = 'cover';
    else if (page.file.endsWith('/' + indexName) && folderPages(folderOf(page.file)).length) kind = 'folder';
    else if (Object.keys(meta).length) kind = 'element';
    else if (!['open.md', 'to-make.md'].includes(page.file) && rest.length >= 3) kind = 'topic';
    inf = { meta, pre, sections, title: parts.title || page.title, lede: parts.lede, preRest: parts.rest, opens, makes, open, make, todo: Math.max(0, make - made), kind };
    infos.set(page.file, inf);
    return inf;
  }

  function statusOf(page) {
    const status = info(page).meta.status;
    return status === 'test' || status === 'direction' ? status : '';
  }

  const STATUS_NAMES = { test: 'test content', direction: 'direction' };

  function contentChip(status) {
    return el('span', 'chip status-' + status, STATUS_NAMES[status]);
  }

  function isElement(page) {
    return info(page).kind === 'element';
  }

  function plain(text) {
    return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s*\(the user,[^)]*\)/g, '').replace(/^#+\s+.*$/gm, '').replace(/[`*_>|]/g, '').replace(/\s+/g, ' ').trim();
  }

  const LABEL = /^([A-Z][A-Za-z'’-]*(?: [A-Za-z'’-]+){0,2}):\s+(\S.*)$/;
  const FACT_LIMIT = 200;

  function sentences(text) {
    const out = [];
    let start = 0;
    let brackets = 0;
    let parens = 0;
    let code = false;
    let quote = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '`') code = !code;
      else if (code) continue;
      else if (c === '[') brackets++;
      else if (c === ']') brackets = Math.max(0, brackets - 1);
      else if (c === '(') parens++;
      else if (c === ')') parens = Math.max(0, parens - 1);
      else if (c === '"') quote = !quote;
      else if (c === '“') quote = true;
      else if (c === '”') quote = false;
      else if (c === '.' && !brackets && !parens && !quote && text[i + 1] === ' ' && /[A-Z]/.test(text[i + 2] || '')) {
        out.push(text.slice(start, i + 1).trim());
        start = i + 2;
      }
    }
    out.push(text.slice(start).trim());
    return out.filter(Boolean);
  }

  function factsOf(text) {
    const parts = sentences(text);
    if (!LABEL.test(parts[0])) return null;
    const rows = [];
    const rest = [];
    for (const part of parts) {
      const match = part.match(LABEL);
      if (match && match[2].length <= FACT_LIMIT) rows.push([match[1], match[2].replace(/\.$/, '')]);
      else rest.push(part);
    }
    return rows.length ? { rows, rest } : null;
  }

  function decidedParts(text) {
    const rows = [];
    const left = [];
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length) {
      const bullet = lines[i].match(/^[-*+]\s+(.*)$/);
      if (!bullet) {
        left.push(lines[i++]);
        continue;
      }
      const item = [lines[i++]];
      while (i < lines.length && lines[i].trim() && /^\s/.test(lines[i])) item.push(lines[i++]);
      const facts = item.length === 1 ? factsOf(bullet[1]) : null;
      if (!facts) {
        left.push(...item);
        continue;
      }
      rows.push(...facts.rows);
      facts.rest.forEach((sentence) => left.push('- ' + sentence));
    }
    return { rows, left: left.join('\n') };
  }

  function factSheet(rows) {
    const sheet = el('dl', 'facts');
    for (const [label, value] of rows) {
      sheet.append(el('dt', '', label));
      const cell = el('dd');
      cell.append(...inline(value));
      sheet.append(cell);
    }
    return sheet;
  }

  function dataButton(path) {
    const data = el('button', 'data', 'Data: ' + path);
    data.title = 'Open the file the game reads';
    data.addEventListener('click', () => vscode.postMessage({ type: 'open', file: path }));
    return data;
  }

  function drawerKey(kind) {
    return renderFile + '|' + kind;
  }

  function headChips(page, inf, shell) {
    const chips = el('div', 'chips');
    if (statusOf(page)) chips.append(contentChip(statusOf(page)));
    if (inf.meta.in) chips.append(statusChip(inf.meta.in));
    if (inf.meta.data) chips.append(dataButton(inf.meta.data));
    const read = state.mode === 'read';
    const kinds = [];
    if (inf.opens.length) kinds.push(['open', inf.open ? inf.open + ' open' : 'open', 'open']);
    if (inf.makes.length) kinds.push(['make', inf.make ? (inf.todo ? inf.todo + ' to make' : inf.make + ' made') : 'to make', inf.todo || !inf.make ? 'todo' : 'done']);
    for (const [kind, label, tone] of kinds) {
      if (!read) {
        const text = kind === 'make' && inf.make ? (page.made || []).length + ' of ' + inf.make + ' made' : label;
        chips.append(el('span', 'chip ' + tone, text));
        continue;
      }
      const chip = el('button', 'chip fold-chip ' + tone, label);
      chip.title = kind === 'open' ? 'Show the open questions' : 'Show what is to make';
      chip.dataset.drawer = kind;
      chip.addEventListener('click', () => {
        const drawer = shell.querySelector('.drawer[data-kind="' + kind + '"]');
        setDrawer(drawer, drawer.hidden);
      });
      chips.append(chip);
    }
    return chips;
  }

  function drawers(page, inf, shell) {
    const box = el('div', 'drawers');
    for (const [kind, sections] of [['open', inf.opens], ['make', inf.makes]]) {
      if (!sections.length) continue;
      const drawer = el('div', 'drawer');
      drawer.dataset.kind = kind;
      drawer.dataset.key = drawerKey(kind);
      for (const section of sections) {
        const title = el('h2', 'drawer-title', section.title);
        title.id = headingId(section.title);
        drawer.append(title, blocks(section.text, page.made || []));
      }
      drawer.hidden = !state.drawers[drawer.dataset.key];
      drawer.chip = shell.querySelector('.fold-chip[data-drawer="' + kind + '"]');
      if (drawer.chip) drawer.chip.classList.toggle('on', !drawer.hidden);
      box.append(drawer);
    }
    return box;
  }

  function sectionView(section, made) {
    const box = el('section', 'plain-section');
    const title = el('h2', '', section.title);
    title.id = headingId(section.title);
    box.append(title, blocks(section.text, made));
    return box;
  }

  function unitsOf(fragment) {
    const units = [];
    for (const node of fragment.children) {
      if (/^H[1-6]$/.test(node.tagName)) continue;
      if (node.tagName === 'UL' || node.tagName === 'OL') units.push(...node.children);
      else units.push(node);
    }
    return units;
  }

  function glanceOf(unit) {
    const line = el('p', 'glance-line');
    if (unit.tagName === 'LI') {
      for (const child of unit.childNodes) {
        if (child.nodeType === 1 && (child.tagName === 'UL' || child.tagName === 'OL')) continue;
        line.append(child.cloneNode(true));
      }
    } else line.append(...[...unit.childNodes].map((child) => child.cloneNode(true)));
    return line;
  }

  function partView(file, section, made, open) {
    const part = el('section', 'part');
    const id = headingId(section.title);
    part.id = id;
    part.dataset.key = file + '#' + id;
    const body = blocks(section.text, made);
    const units = unitsOf(body);
    const first = units.find((unit) => unit.tagName === 'P' || unit.tagName === 'LI');
    const more = units.length - (first ? 1 : 0);
    const reading = state.mode === 'read' && !open;
    const foldable = reading && more > 0;
    const heading = el('h2');
    const full = el('div', 'full');
    full.append(body);
    if (!foldable) {
      heading.textContent = section.title;
      part.append(heading, full);
      return part;
    }
    part.classList.toggle('folded', !state.unfolded[part.dataset.key]);
    const toggle = el('button', 'fold');
    toggle.append(el('span', 'caret'), document.createTextNode(section.title));
    toggle.addEventListener('click', () => setPart(part, part.classList.contains('folded')));
    heading.append(toggle);
    const glance = el('div', 'glance');
    if (first) glance.append(glanceOf(first));
    const rest = el('button', 'more', more + (more === 1 ? ' more line' : ' more lines'));
    rest.addEventListener('click', () => setPart(part, true));
    glance.append(rest);
    part.append(heading, glance, full);
    return part;
  }

  function tocList(entries, className) {
    const nav = el('nav', 'toc ' + (className || ''));
    nav.append(el('div', 'toc-title', 'On this page'));
    const items = el('ul');
    for (const entry of entries) {
      const item = el('li', entry.level ? 'sub' : '');
      const link = el('a', '', entry.title);
      link.href = '#';
      link.dataset.target = entry.id;
      link.addEventListener('click', (event) => { event.preventDefault(); reveal(entry.id); });
      item.append(link);
      items.append(item);
    }
    nav.append(items);
    return nav;
  }

  function unfoldButtons(scope) {
    const row = el('div', 'unfold');
    for (const [label, on] of [['Unfold all', true], ['Fold all', false]]) {
      const button = el('button', 'quiet', label);
      button.addEventListener('click', () => scope.querySelectorAll('.part').forEach((part) => part.dataset.key && part.querySelector('.glance') && setPart(part, on)));
      row.append(button);
    }
    return row;
  }

  function elementBody(page, inf, doc) {
    const out = el('div', 'body');
    if (inf.preRest) out.append(blocks(inf.preRest, page.made || []));
    const decided = inf.sections.filter((s) => s.kind === 'decided');
    const leftover = [];
    const rows = [];
    for (const section of decided) {
      const parts = decidedParts(section.text);
      rows.push(...parts.rows);
      leftover.push(parts.left);
    }
    const sheet = rows.length ? factSheet(rows) : null;
    const left = leftover.join('\n').trim();
    if (inf.meta.picture || sheet) {
      const top = el('div', 'dossier' + (inf.meta.picture ? ' with-picture' : ''));
      if (inf.meta.picture) {
        const figure = el('figure', 'portrait');
        figure.append(rootPicture(inf.meta.picture));
        top.append(figure);
      }
      if (sheet) top.append(sheet);
      out.append(top);
    }
    if (left) {
      const decidedBox = el('div', 'decided');
      decidedBox.append(blocks(left, page.made || []));
      out.append(decidedBox);
    }
    for (const section of inf.sections) {
      if (section.kind === 'decided') continue;
      if (section.kind === 'other') out.append(sectionView(section, page.made || []));
      else if (state.mode === 'work') out.append(sectionView(section, page.made || []));
    }
    return out;
  }

  function topicBody(page, inf, doc) {
    const out = el('div', 'body');
    if (inf.preRest) out.append(blocks(inf.preRest, page.made || []));
    const read = state.mode === 'read';
    const shown = inf.sections.filter((s) => !read || (s.kind !== 'open' && s.kind !== 'make'));
    const article = el('div', 'parts');
    for (const section of shown) article.append(partView(page.file, section, page.made || [], doc));
    out.append(article);
    return { out, toc: shown.map((s) => ({ title: s.title, id: article.querySelector('.part:nth-child(' + (shown.indexOf(s) + 1) + ')').id })) };
  }

  function plainBody(page, inf) {
    const out = el('div', 'body');
    if (inf.preRest) out.append(blocks(inf.preRest, page.made || []));
    for (const section of inf.sections) {
      if (state.mode === 'read' && (section.kind === 'open' || section.kind === 'make')) continue;
      out.append(sectionView(section, page.made || []));
    }
    return out;
  }

  function galleryItems(folder) {
    const items = folderPages(folder).map((page) => ({ page, inf: info(page) }));
    return items.sort((a, b) => outRank(a.inf) - outRank(b.inf) || a.page.title.localeCompare(b.page.title));
  }

  function describe(inf) {
    return plain(inf.lede);
  }

  function thumbnail(inf, className) {
    const box = el('div', className || 'thumb');
    if (inf.meta.picture) {
      const image = el('img');
      image.src = picturesBase + '/' + inf.meta.picture;
      image.alt = '';
      image.decoding = 'async';
      box.append(image);
    }
    return box;
  }

  function gallery(page) {
    const folder = folderOf(page.file);
    const items = galleryItems(folder);
    const box = el('div', 'gallery-box');
    const chosen = Object.assign({ in: 'all', content: 'all' }, state.filters[folder]);
    const contentOf = (item) => statusOf(item.page) || 'design';
    const groups = [
      ['in', 'all', IN_ORDER.filter((status) => items.some((item) => item.inf.meta.in === status)).map((status) => [status, IN_NAMES[status], (item) => item.inf.meta.in === status])],
      ['content', 'any content', ['design', 'direction', 'test'].filter((kind) => items.some((item) => contentOf(item) === kind)).map((kind) => [kind, kind === 'test' ? 'test content' : kind, (item) => contentOf(item) === kind])],
    ];
    const row = el('div', 'filters');
    for (const [key, allLabel, choices] of groups) {
      if (choices.length < 2) continue;
      for (const [value, label, test] of [['all', allLabel, () => true], ...choices]) {
        const chip = el('button', 'chip filter' + (chosen[key] === value ? ' on' : ''), label + ' ' + items.filter(test).length);
        chip.addEventListener('click', () => { state.filters[folder] = Object.assign({}, chosen, { [key]: value }); save(); render(); });
        row.append(chip);
      }
      row.append(el('span', 'filter-gap'));
    }
    if (row.querySelector('.filter')) box.append(row);
    const grid = el('div', 'gallery');
    for (const item of items) {
      const { page: target, inf } = item;
      if (chosen.in !== 'all' && inf.meta.in !== chosen.in) continue;
      if (chosen.content !== 'all' && contentOf(item) !== chosen.content) continue;
      const card = el('a', 'card' + (outRank(inf) ? ' dim' : '') + (statusOf(target) === 'test' ? ' test' : ''));
      card.href = '#';
      card.dataset.file = target.file;
      card.append(thumbnail(inf), el('h3', '', target.title));
      const line = describe(inf);
      if (line) card.append(el('p', 'line', line));
      const foot = el('div', 'foot');
      if (statusOf(target)) foot.append(contentChip(statusOf(target)));
      if (inf.meta.in) foot.append(statusChip(inf.meta.in));
      if (inf.open) foot.append(el('span', 'count', inf.open + ' open'));
      card.append(foot);
      card.addEventListener('click', (event) => { event.preventDefault(); go(target.file); });
      grid.append(card);
    }
    box.append(grid);
    return box;
  }

  function classSettings(given) {
    const panel = given.panel || {};
    const families = panel.families || [];
    const byKey = (key) => families.find((family) => family.key === key);
    return {
      tiers: Object.keys(given.tiers || {}).concat(''),
      tierLabels: Object.assign({}, given.tiers || {}, { '': 'No tier yet' }),
      people: given.people || '',
      page: panel.classes || '',
      emblems: panel.emblems || {},
      busts: panel.busts || '',
      fonts: panel.fonts || {},
      iconNames: panel.iconNames || {},
      families,
      fallback: byKey(panel.fallback) || families[0] || { key: '', title: '', icon: '', marks: [] },
      matchOrder: (panel.matchOrder || families.map((family) => family.key)).map(byKey).filter(Boolean),
    };
  }

  let classes = classSettings({});

  function iconMark(name, title) {
    const mark = el('span', 'icon-mark');
    const svg = icons[name] && new DOMParser().parseFromString(icons[name], 'image/svg+xml').documentElement;
    if (svg && svg.nodeName === 'svg') mark.append(document.importNode(svg, true));
    mark.title = title || name;
    return mark;
  }

  function peoplePage(people) {
    return classes.people ? findPage(classes.people + '/' + people + '.md') : null;
  }

  function peopleTitle(people) {
    const page = peoplePage(people);
    return page ? page.title : people;
  }

  function peopleIconName(people) {
    const page = peoplePage(people);
    return page ? iconsOf(info(page))[0] || '' : '';
  }

  function peopleEmblem(people) {
    return emblem('people', people, peopleIconName(people));
  }

  function iconsOf(inf) {
    return (inf.meta.icons || '').split(',').map((name) => name.trim()).filter(Boolean);
  }

  function isClassBoard(folder) {
    return folderPages(folder).some((page) => info(page).meta.tier);
  }

  let fontsLoaded = false;

  function loadFonts() {
    const faces = Object.entries(classes.fonts);
    if (fontsLoaded || !window.FontFace || !faces.length) return;
    fontsLoaded = true;
    for (const [weight, file] of faces) {
      new FontFace('BoardFont', 'url("' + picturesBase + '/' + file + '")', { weight }).load().then((face) => document.fonts.add(face)).catch(() => {});
    }
  }

  function emblem(kind, name, fallback) {
    const box = el('span', 'emblem');
    const drawn = () => {
      box.classList.add('drawn');
      if (fallback) box.append(iconMark(fallback));
    };
    if (!classes.emblems[kind]) {
      drawn();
      return box;
    }
    const image = el('img');
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', () => {
      image.remove();
      drawn();
    });
    image.src = picturesBase + '/' + classes.emblems[kind] + '/' + name + '.webp';
    box.append(image);
    return box;
  }

  function stemOf(file) {
    return file.split('/').pop().replace(/\.md$/, '');
  }

  function familyOf(inf) {
    const icons = iconsOf(inf);
    const found = classes.matchOrder.find((family) => (family.marks || []).some((mark) => icons.includes(mark)));
    return (found || classes.fallback).key;
  }

  function family(key) {
    return classes.families.find((f) => f.key === key) || classes.fallback;
  }

  function tinted(node, key) {
    const tint = family(key).tint;
    if (tint) node.style.setProperty('--tint', tint);
    return node;
  }

  function bustOf(item) {
    const box = el('span', 'bust');
    const image = el('img');
    image.alt = '';
    image.decoding = 'async';
    const stem = stemOf(item.page.file);
    const sources = [[classes.busts, false], [classes.emblems.classes, true]].filter(([folder]) => folder);
    const next = () => {
      if (!sources.length) {
        image.remove();
        box.append(iconMark(iconsOf(item.inf)[0] || 'skill'));
        return;
      }
      const [folder, emblemOnly] = sources.shift();
      box.classList.toggle('emblem-only', emblemOnly);
      image.src = picturesBase + '/' + folder + '/' + stem + '.webp';
    };
    image.addEventListener('error', next);
    box.append(image);
    next();
    return box;
  }

  function linkTiles(names, byName, onPick) {
    const row = el('span', 'kin-row');
    for (const name of names) {
      const item = byName.get(name);
      if (!item) continue;
      const tile = tinted(el('button', 'class-tile small'), familyOf(item.inf));
      tile.title = item.page.title;
      tile.append(bustOf(item));
      tile.addEventListener('click', () => onPick(name));
      const label = el('span', 'kin');
      label.append(tile, el('span', '', item.page.title));
      row.append(label);
    }
    return row;
  }

  function classCard(item, byName, intoOf, onPick) {
    const { page: target, inf } = item;
    const card = el('div', 'class-card');
    const sheet = el('div', 'sheet');
    if (inf.meta.picture) {
      const image = el('img');
      image.src = picturesBase + '/' + inf.meta.picture;
      image.alt = '';
      image.addEventListener('click', () => vscode.postMessage({ type: 'open', file: inf.meta.picture }));
      sheet.append(image);
    }
    const text = el('div', 'text');
    text.append(el('div', 'eyebrow-line', (classes.tierLabels[inf.meta.tier || ''] || inf.meta.tier) + '  ·  ' + family(familyOf(inf)).title));
    const name = el('div', 'class-name');
    name.append(emblem('classes', stemOf(target.file), iconsOf(inf)[0] || 'skill'), el('span', '', target.title));
    text.append(name);
    const who = el('div', 'who');
    if (inf.meta.people) who.append(peopleEmblem(inf.meta.people), el('span', '', peopleTitle(inf.meta.people) + ' only'));
    else who.append(el('span', '', 'Shared by every people'));
    text.append(who);
    if (inf.meta.role) text.append(el('div', 'role-line', inf.meta.role));
    const marks = el('div', 'mark-line');
    iconsOf(inf).forEach((icon) => {
      const mark = el('span', 'mark');
      mark.append(iconMark(icon), el('span', '', classes.iconNames[icon] || icon));
      marks.append(mark);
    });
    text.append(marks);
    const from = (inf.meta.from || '').split(',').map((n) => n.trim()).filter((n) => byName.has(n));
    const into = intoOf.get(stemOf(target.file)) || [];
    if (from.length) {
      const line = el('div', 'kin-line');
      line.append(el('span', 'kin-label', 'Grows from'), linkTiles(from, byName, onPick));
      text.append(line);
    }
    if (into.length) {
      const line = el('div', 'kin-line');
      line.append(el('span', 'kin-label', 'Grows into'), linkTiles(into, byName, onPick));
      text.append(line);
    }
    const open = el('button', 'open-page', 'Open the page');
    open.addEventListener('click', () => go(target.file));
    text.append(open);
    card.append(sheet, text);
    return card;
  }

  function classBoard(page) {
    loadFonts();
    const folder = folderOf(page.file);
    const everything = galleryItems(folder);
    const chosen = Object.assign({ people: 'all', aside: false }, state.filters[folder]);
    const asideCount = everything.filter((item) => isAside(item.inf)).length;
    const items = chosen.aside ? everything : everything.filter((item) => !isAside(item.inf));
    const pick = (change) => { state.filters[folder] = Object.assign({}, chosen, change); save(); render(); };
    const peopleOf = (item) => item.inf.meta.people || '';
    const peoples = [...new Set(items.map(peopleOf))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
    if (!peoples.includes(chosen.people)) chosen.people = 'all';
    const inView = (item) => chosen.people === 'all' || peopleOf(item) === '' || peopleOf(item) === chosen.people;
    const allByName = new Map(items.map((item) => [stemOf(item.page.file), item]));
    const intoOf = new Map();
    for (const item of items) {
      for (const parent of (item.inf.meta.from || '').split(',').map((n) => n.trim()).filter(Boolean)) {
        intoOf.set(parent, [...(intoOf.get(parent) || []), stemOf(item.page.file)]);
      }
    }
    const shown = items.filter(inView);
    const box = el('div', 'class-tree');
    const bar = el('div', 'tree-bar');
    for (const value of ['all', ...peoples]) {
      const chip = el('button', 'tree-chip' + (chosen.people === value ? ' on' : ''));
      if (value && value !== 'all') chip.append(peopleEmblem(value));
      chip.append(el('span', '', value === 'all' ? 'All peoples' : value === '' ? 'Shared' : peopleTitle(value)));
      if (value && value !== 'all') chip.title = 'The shared classes and the ' + peopleTitle(value) + "'s own";
      chip.addEventListener('click', () => pick({ people: value, selected: chosen.selected }));
      bar.append(chip);
    }
    if (asideCount) {
      const chip = el('button', 'tree-chip set-aside' + (chosen.aside ? ' on' : ''), 'Set aside ' + asideCount);
      chip.title = chosen.aside ? 'Hide the classes set aside' : 'Show the classes set aside, dimmed';
      chip.addEventListener('click', () => pick({ aside: !chosen.aside }));
      bar.append(chip);
    }
    box.append(bar);
    let selected = shown.find((item) => stemOf(item.page.file) === chosen.selected) || shown[0];
    const cardBox = el('div', 'card-box');
    box.append(cardBox);
    const grid = el('div', 'tier-grid');
    grid.style.setProperty('--families', classes.families.length);
    const tiles = new Map();
    const select = (name) => {
      const item = allByName.get(name);
      if (!item) return;
      selected = item;
      chosen.selected = name;
      state.filters[folder] = Object.assign({}, state.filters[folder], { selected: name });
      save();
      const kin = new Set([...(item.inf.meta.from || '').split(',').map((n) => n.trim()), ...(intoOf.get(name) || [])]);
      for (const [stem, tile] of tiles) {
        tile.classList.toggle('on', stem === name);
        tile.classList.toggle('kin', kin.has(stem));
      }
      grid.querySelectorAll('.tier-row').forEach((row) => row.classList.toggle('on', row.dataset.tier === (item.inf.meta.tier || '')));
      cardBox.replaceChildren(classCard(item, allByName, intoOf, select));
    };
    grid.append(el('span', 'grid-corner', 'Tier'));
    for (const { title, icon } of classes.families) {
      const head = el('span', 'family-head');
      head.append(iconMark(icon), el('span', '', title));
      grid.append(head);
    }
    const tiers = classes.tiers.filter((tier) => tier || shown.some((item) => !item.inf.meta.tier));
    for (const tier of tiers) {
      const row = el('div', 'tier-row');
      row.dataset.tier = tier;
      row.append(el('span', 'tier-name', classes.tierLabels[tier]));
      for (const { key } of classes.families) {
        const cell = el('span', 'tier-cell');
        const inCell = shown.filter((item) => (item.inf.meta.tier || '') === tier && familyOf(item.inf) === key).sort((a, b) => peoples.indexOf(peopleOf(a)) - peoples.indexOf(peopleOf(b)) || a.page.title.localeCompare(b.page.title));
        for (const item of inCell) {
          const stem = stemOf(item.page.file);
          const tile = tinted(el('button', 'class-tile' + (outRank(item.inf) ? ' dim' : '')), key);
          tile.title = item.page.title + (item.inf.meta.people ? ' · ' + peopleTitle(item.inf.meta.people) : '');
          tile.append(bustOf(item));
          if (item.inf.meta.people) {
            const badge = peopleEmblem(item.inf.meta.people);
            badge.classList.add('badge');
            tile.append(badge);
          }
          tile.addEventListener('mouseenter', () => select(stem));
          tile.addEventListener('focus', () => select(stem));
          tile.addEventListener('click', () => go(item.page.file));
          tiles.set(stem, tile);
          cell.append(tile);
        }
        row.append(cell);
      }
      grid.append(row);
    }
    box.append(grid);
    if (selected) select(stemOf(selected.page.file));
    return box;
  }

  function coverGroups(inf) {
    const groups = [];
    for (const section of inf.sections) {
      if (/^how a page/i.test(section.title)) continue;
      const items = section.text.split('\n').map((line) => line.match(/^[-*]\s+\[([^\]]+)\]\(([^)\s]+)\)\s*:?\s*(.*)$/)).filter(Boolean).map((m) => ({ title: m[1], href: m[2], line: m[3].replace(/^,\s*/, '') }));
      if (items.length) groups.push({ title: section.title, items });
    }
    return groups;
  }

  function wholeWiki() {
    const total = () => ({ pages: 0, open: 0, make: 0, made: 0 });
    const design = total();
    const test = total();
    for (const page of pages) {
      if (page.file === 'open.md' || page.file === 'to-make.md' || page.file === home) continue;
      const inf = info(page);
      const sum = statusOf(page) === 'test' ? test : design;
      sum.pages++;
      sum.open += inf.open;
      sum.make += inf.make;
      sum.made += Math.min(inf.make, (page.made || []).length);
    }
    design.todo = design.make - design.made;
    test.todo = test.make - test.made;
    return { design, test };
  }

  function counter(number, label, file) {
    const box = el(file ? 'a' : 'div', 'counter');
    box.append(el('span', 'number', String(number)), el('span', 'label', label));
    if (file && findPage(file)) {
      box.href = '#';
      box.addEventListener('click', (event) => { event.preventDefault(); go(file); });
    }
    return box;
  }

  function coverBody(page, inf) {
    const out = el('div', 'body cover');
    const totals = wholeWiki();
    const counters = el('div', 'counters');
    counters.append(counter(totals.design.pages, 'pages'), counter(totals.design.open, 'open questions', 'open.md'), counter(totals.design.todo, 'things to make', 'to-make.md'));
    if (totals.test.pages) {
      const apart = counter(totals.test.pages, 'test pages');
      apart.classList.add('apart');
      apart.title = totals.test.open + ' open, ' + totals.test.todo + ' to make, counted apart';
      counters.append(el('span', 'rule'), apart);
    }
    out.append(counters);
    for (const group of coverGroups(inf)) {
      const area = el('div', 'area' + (/test/i.test(group.title) ? ' test' : ''));
      const heading = el('h2', '', group.title);
      heading.id = headingId(group.title);
      const tiles = el('div', 'tiles');
      for (const item of group.items) {
        const target = pageFor('README.md', item.href);
        if (!target) continue;
        const tile = el('a', 'tile');
        tile.href = '#';
        tile.append(el('h3', '', item.title));
        const line = el('p', 'line');
        line.append(...inline(item.line).map((node) => (node.nodeName === 'A' ? document.createTextNode(node.textContent) : node)));
        tile.append(line);
        if (info(target).kind === 'folder') tile.append(el('span', 'count', folderPages(folderOf(target.file)).length + ' pages'));
        tile.addEventListener('click', (event) => { event.preventDefault(); go(target.file); });
        tiles.append(tile);
      }
      area.append(heading, tiles);
      out.append(area);
    }
    const how = inf.sections.find((s) => /^how a page/i.test(s.title));
    const folded = el('details', 'how');
    folded.append(el('summary', '', how ? how.title : 'About this wiki'));
    if (inf.preRest) folded.append(blocks(inf.preRest));
    if (how) folded.append(blocks(how.text));
    if (inf.preRest || how) out.append(folded);
    return out;
  }

  function pageShell(page, opts = {}) {
    const inf = info(page);
    const shell = el('div', 'shell kind-' + inf.kind);
    const head = el('header', 'head');
    const folder = folderOf(page.file);
    const index = folder && page.file !== folder + '/' + indexName ? findPage(folder + '/' + indexName) : null;
    if (index && inf.kind !== 'topic') {
      const eyebrow = el('a', 'eyebrow', info(index).title);
      eyebrow.href = '#';
      eyebrow.addEventListener('click', (event) => { event.preventDefault(); go(index.file); });
      head.append(eyebrow);
    }
    const title = el('h1', 'page-title', inf.title);
    title.id = opts.doc ? page.file + ':' : headingId(inf.title);
    head.append(title);
    if (inf.lede) {
      const lede = el('p', 'lede');
      lede.append(...inline(inf.lede));
      head.append(lede);
    }
    head.append(headChips(page, inf, shell));
    shell.append(head);
    if (state.mode === 'read') shell.append(drawers(page, inf, shell));
    if (inf.kind === 'cover') shell.append(coverBody(page, inf));
    else if (inf.kind === 'folder') {
      const body = el('div', 'body');
      if (!opts.doc) body.append(isClassBoard(folderOf(page.file)) ? classBoard(page) : gallery(page));
      if (inf.preRest) body.append(blocks(inf.preRest, page.made || []));
      for (const section of inf.sections) {
        if (section.kind === 'open' || section.kind === 'make') {
          if (state.mode === 'work') body.append(sectionView(section, page.made || []));
        } else if (!/^pages$/i.test(section.title)) body.append(sectionView(section, page.made || []));
      }
      shell.append(body);
    } else if (inf.kind === 'element') shell.append(elementBody(page, inf, opts.doc));
    else if (inf.kind === 'topic') {
      const { out, toc } = topicBody(page, inf, opts.doc);
      if (opts.doc) shell.append(out);
      else {
        const layout = el('div', 'layout has-toc');
        const buttons = state.mode === 'read' ? unfoldButtons(out) : null;
        const side = tocList(toc);
        if (buttons) side.append(buttons);
        layout.append(side, out);
        if (buttons) head.append(unfoldButtons(out));
        shell.append(layout);
      }
    } else shell.append(plainBody(page, inf));
    return shell;
  }

  function linksIn(page) {
    return [...page.text.matchAll(/\[[^\]]*\]\(([^)\s#]+)(#[^)\s]*)?\)/g)].map((m) => m[1]).filter((href) => !/^[a-z]+:/i.test(href));
  }

  function linkedFrom(file) {
    return pages.filter((p) => p.file !== file && linksIn(p).some((href) => (pageFor(p.file, href) || {}).file === file));
  }

  function orderedParts() {
    const cover = findPage(home);
    if (!cover) return [];
    const parts = [];
    for (const group of coverGroups(info(cover))) {
      const targets = group.items.map((item) => pageFor(home, item.href)).filter(Boolean);
      const loose = targets.filter((t) => info(t).kind !== 'folder');
      if (loose.length) parts.push({ title: group.title, pages: loose });
      for (const index of targets) {
        if (info(index).kind !== 'folder') continue;
        const folder = folderOf(index.file);
        const named = [...index.text.matchAll(/\[[^\]]*\]\(([^)\s#]+\.md)\)/g)].map((m) => findPage(resolve(index.file, m[1]))).filter((p) => p && folderOf(p.file) === folder && p.file !== index.file);
        const others = folderPages(folder).filter((p) => !named.includes(p)).sort((a, b) => a.title.localeCompare(b.title));
        parts.push({ title: index.title, pages: [index, ...new Set([...named, ...others])] });
      }
    }
    return parts;
  }

  function documentParts() {
    const parts = [];
    const direction = [];
    const test = [];
    for (const part of orderedParts()) {
      const mine = part.pages.filter((p) => !statusOf(p));
      if (mine.length) parts.push({ title: part.title, pages: mine });
      direction.push(...part.pages.filter((p) => statusOf(p) === 'direction'));
      test.push(...part.pages.filter((p) => statusOf(p) === 'test'));
    }
    if (direction.length) parts.push({ title: 'Directions', pages: direction });
    if (test.length && state.documentTest) parts.push({ title: 'Test content', pages: test });
    return { parts, tests: test.length };
  }

  function documentFiles() {
    return new Set(documentParts().parts.flatMap((part) => part.pages.map((p) => p.file)));
  }

  function documentView() {
    const { parts, tests } = documentParts();
    const layout = el('div', 'layout has-toc doc');
    const toc = el('nav', 'toc');
    toc.append(el('div', 'toc-title', 'Contents'));
    const outline = el('ul');
    const article = el('div', 'doc-body');
    const total = parts.reduce((sum, part) => sum + part.pages.length, 0);
    const title = el('h1', 'doc-title', 'The game design');
    const intro = el('p', 'lede', total + ' pages in reading order: the design first, then the directions. What is decided; open questions and things to make fold behind chips.');
    const head = el('header', 'head');
    head.append(title, intro);
    article.append(head);
    parts.forEach((part, p) => {
      const partId = 'doc-part-' + p;
      const group = el('li', 'part-entry');
      const groupLink = el('a', '', part.title);
      groupLink.href = '#';
      groupLink.dataset.target = partId;
      groupLink.addEventListener('click', (event) => { event.preventDefault(); reveal(partId); });
      const inner = el('ul');
      group.append(groupLink, inner);
      outline.append(group);
      const title = el('h2', 'part-title', part.title);
      title.id = partId;
      article.append(title);
      for (const page of part.pages) {
        startRender(page.file, page.file + ':');
        const entry = el('li');
        const link = el('a', '', info(page).title);
        link.href = '#';
        link.dataset.target = page.file + ':';
        link.addEventListener('click', (event) => { event.preventDefault(); reveal(page.file + ':'); });
        entry.append(link);
        inner.append(entry);
        const section = el('section', 'doc-page');
        section.append(pageShell(page, { doc: true }));
        article.append(section);
      }
    });
    toc.append(outline);
    if (tests) {
      const end = el('p', 'doc-end');
      end.append(document.createTextNode(state.documentTest ? tests + ' test pages are appended after the directions. ' : tests + ' test pages are not shown. '));
      const switcher = el('button', 'quiet', state.documentTest ? 'Remove them' : 'Append them');
      switcher.addEventListener('click', () => { state.documentTest = !state.documentTest; save(); render(); });
      end.append(switcher);
      article.append(end);
    }
    layout.append(toc, article);
    return layout;
  }

  function branch(key, label, count, children, holds, kind) {
    const item = el('li', 'branch ' + kind);
    const details = el('details');
    details.open = holds || state.tree[key] === true;
    details.addEventListener('toggle', () => { state.tree[key] = details.open; save(); });
    const summary = el('summary');
    summary.append(...label);
    if (count) {
      const total = el('span', 'count', String(count));
      total.title = count + ' page' + (count > 1 ? 's' : '');
      summary.append(total);
    }
    details.append(summary, children);
    item.append(details);
    return item;
  }

  function byTitle(list) {
    return list.slice().sort((a, b) => a.title.localeCompare(b.title));
  }

  function pageList(list) {
    const box = el('ul', 'level');
    byTitle(list).forEach((page) => box.append(pageItem(page)));
    return box;
  }

  function classLevels(folder, inside) {
    const box = el('ul', 'level');
    const peopleOf = (page) => info(page).meta.people || '';
    const peoples = [...new Set(inside.map(peopleOf))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || peopleTitle(a).localeCompare(peopleTitle(b)));
    for (const people of peoples) {
      const mine = inside.filter((page) => peopleOf(page) === people);
      const list = el('ul', 'level');
      for (const tier of classes.tiers) {
        const here = mine.filter((page) => (info(page).meta.tier || '') === tier);
        if (!here.length) continue;
        list.append(el('li', 'tier-label', classes.tierLabels[tier]));
        byTitle(here).forEach((page) => list.append(pageItem(page)));
      }
      const label = people ? [peopleEmblem(people), el('span', 'name', peopleTitle(people))] : [el('span', 'name', 'Shared by all')];
      box.append(branch('people:' + folder + ':' + people, label, mine.length, list, mine.some((page) => page.file === state.page), 'people'));
    }
    return box;
  }

  function folderBranch(index) {
    const folder = folderOf(index.file);
    const inside = folderPages(folder);
    const holds = state.page === index.file || inside.some((page) => page.file === state.page);
    const list = inside.some((page) => info(page).meta.tier) ? classLevels(folder, inside) : pageList(inside);
    return { item: branch('folder:' + folder, [pageLink(index)], inside.length, list, holds, 'folder'), holds, files: [index, ...inside].map((page) => page.file) };
  }

  function sideTree() {
    const box = el('ul', 'level top');
    const placed = new Set();
    for (const file of [home, 'open.md', 'to-make.md']) {
      const page = findPage(file);
      if (!page) continue;
      placed.add(file);
      box.append(pageItem(page));
    }
    const cover = findPage(home);
    const groups = cover ? coverGroups(info(cover)) : [];
    for (const group of groups) {
      const list = el('ul', 'level');
      let holds = false;
      let count = 0;
      for (const entry of group.items) {
        const target = pageFor(home, entry.href);
        if (!target || placed.has(target.file)) continue;
        if (info(target).kind === 'folder') {
          const node = folderBranch(target);
          node.files.forEach((file) => placed.add(file));
          list.append(node.item);
          holds = holds || node.holds;
          count += node.files.length;
        } else {
          placed.add(target.file);
          list.append(pageItem(target));
          holds = holds || target.file === state.page;
          count++;
        }
      }
      box.append(branch('group:' + group.title, [el('span', 'name', group.title)], count, list, holds, 'group' + (/test/i.test(group.title) ? ' test' : '')));
    }
    const rest = pages.filter((page) => !placed.has(page.file));
    if (rest.length) box.append(branch('group:elsewhere', [el('span', 'name', 'Not on the home page')], rest.length, pageList(rest), rest.some((page) => page.file === state.page), 'group'));
    return box;
  }

  function openTotal(page) {
    return info(page).open;
  }

  function pageLink(page) {
    const node = el('a', [page.file === state.page ? 'current' : '', isAside(info(page)) ? 'aside' : ''].filter(Boolean).join(' '), page.title);
    const open = openTotal(page);
    if (open) {
      const badge = el('span', 'badge', String(open));
      badge.title = open + ' open question' + (open > 1 ? 's' : '');
      node.append(badge);
    }
    if (statusOf(page) === 'test') node.append(el('span', 'tag-test', 'test'));
    node.href = '#';
    node.title = page.file;
    node.addEventListener('click', (event) => { event.preventDefault(); go(page.file); });
    return node;
  }

  function pageItem(page) {
    const item = el('li');
    item.append(pageLink(page));
    return item;
  }

  function matches(page, words) {
    const hay = (page.title + '\n' + page.text).toLowerCase();
    return words.every((word) => hay.includes(word));
  }

  function snippet(page, word) {
    const text = plain(split(page.text).body);
    const at = word ? text.toLowerCase().indexOf(word) : -1;
    if (at < 0) return text.slice(0, 140);
    const start = Math.max(0, at - 60);
    return (start ? '…' : '') + text.slice(start, at + 80) + '…';
  }

  function results() {
    const words = state.search.toLowerCase().split(/\s+/).filter(Boolean);
    const found = pages.filter((p) => matches(p, words));
    const box = el('ul', 'results');
    for (const page of found) {
      const item = el('li');
      item.append(pageLink(page), el('div', 'snippet', snippet(page, words[0])));
      box.append(item);
    }
    if (!found.length) box.append(el('li', 'empty', 'Nothing matches.'));
    return box;
  }

  function paintModes() {
    document.getElementById('mode-read').classList.toggle('on', state.mode === 'read');
    document.getElementById('mode-work').classList.toggle('on', state.mode === 'work');
    document.getElementById('document').classList.toggle('on', state.page === DOCUMENT);
    document.body.dataset.mode = state.mode;
  }

  function render() {
    tree.replaceChildren(state.search.trim() ? results() : sideTree());
    backButton.disabled = !state.history.length;
    document.getElementById('classes').hidden = !(classes.page && findPage(classes.page));
    document.getElementById('classes').classList.toggle('on', Boolean(classes.page) && state.page === classes.page);
    paintModes();
    hideHover();
    if (state.page === DOCUMENT && pages.length) {
      where.textContent = 'wiki: the whole document';
      const saved = state.mode;
      state.mode = 'read';
      pageBox.replaceChildren(documentView());
      state.mode = saved;
      linkedBox.hidden = true;
      markToc();
      return;
    }
    const page = findPage(state.page) || findPage(home) || pages[0];
    if (!page) {
      where.textContent = '';
      pageBox.replaceChildren(el('p', 'empty', 'The wiki has no pages yet.'));
      linkedBox.hidden = true;
      return;
    }
    state.page = page.file;
    save();
    where.textContent = 'wiki/' + page.file;
    startRender(page.file);
    pageBox.replaceChildren(pageShell(page));
    const from = linkedFrom(page.file);
    linkedBox.hidden = !from.length;
    linkedBox.replaceChildren(el('h4', '', 'Linked from'));
    const list = el('ul');
    from.forEach((p) => list.append(pageItem(p)));
    linkedBox.append(list);
    markToc();
  }

  function markToc() {
    const links = [...pageBox.querySelectorAll('.toc a[data-target]')];
    if (!links.length) return;
    let current = null;
    for (const link of links) {
      const target = document.getElementById(link.dataset.target);
      if (target && target.getBoundingClientRect().top <= 90) current = link;
    }
    current = current || links[0];
    for (const link of links) link.classList.toggle('active', link === current);
  }

  let hoverTimer = null;

  function hideHover() {
    clearTimeout(hoverTimer);
    hoverCard.hidden = true;
  }

  function showHover(link) {
    const page = findPage(link.dataset.file);
    if (!page || !isElement(page)) return;
    const inf = info(page);
    hoverCard.replaceChildren(thumbnail(inf, 'thumb small'));
    const text = el('div', 'text');
    text.append(el('strong', '', page.title));
    const line = describe(inf);
    if (line) text.append(el('p', '', line));
    const chips = el('div', 'chips');
    if (statusOf(page)) chips.append(contentChip(statusOf(page)));
    if (inf.meta.in) chips.append(statusChip(inf.meta.in));
    text.append(chips);
    hoverCard.append(text);
    hoverCard.hidden = false;
    const box = link.getBoundingClientRect();
    const width = hoverCard.offsetWidth;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, box.left));
    const below = box.bottom + 6 + hoverCard.offsetHeight < window.innerHeight;
    hoverCard.style.left = left + 'px';
    hoverCard.style.top = (below ? box.bottom + 6 : Math.max(8, box.top - hoverCard.offsetHeight - 6)) + 'px';
  }

  document.addEventListener('mouseover', (event) => {
    const link = event.target.closest && event.target.closest('a[data-file]');
    if (!link || link.classList.contains('card')) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showHover(link), 220);
  });
  document.addEventListener('mouseout', (event) => {
    const link = event.target.closest && event.target.closest('a[data-file]');
    if (link) hideHover();
  });

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message.type !== 'pages') return;
    pages = message.pages || [];
    icons = message.icons || {};
    classes = classSettings(message.settings || {});
    indexName = (message.settings || {}).index || 'README.md';
    wikiFolder = message.folder || wikiFolder;
    loadFonts();
    infos = new Map();
    home = message.home || home;
    errorBox.hidden = !message.error;
    errorBox.textContent = message.error || '';
    if (message.page) go(message.page);
    else render();
  });

  let scrolling = false;
  window.addEventListener('scroll', () => {
    if (scrolling) return;
    scrolling = true;
    requestAnimationFrame(() => { scrolling = false; markToc(); });
  });

  function setMode(mode) {
    state.mode = mode;
    save();
    render();
  }

  search.value = state.search;
  search.addEventListener('input', () => { state.search = search.value; save(); render(); });
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const first = tree.querySelector('a');
    if (first) first.click();
  });
  backButton.addEventListener('click', back);
  document.getElementById('mode-read').addEventListener('click', () => setMode('read'));
  document.getElementById('mode-work').addEventListener('click', () => setMode('work'));
  document.getElementById('document').addEventListener('click', () => go(DOCUMENT));
  document.getElementById('classes').addEventListener('click', () => classes.page && go(classes.page));
  document.getElementById('edit').addEventListener('click', () => state.page && state.page !== DOCUMENT && vscode.postMessage({ type: 'edit', file: state.page }));
  document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
  document.getElementById('new').addEventListener('click', () => vscode.postMessage({ type: 'new', folder: state.page && state.page !== DOCUMENT ? folderOf(state.page) : '' }));
  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowLeft') back();
    if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
      event.preventDefault();
      search.focus();
      search.select();
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
