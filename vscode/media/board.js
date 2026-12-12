(function () {
  const vscode = acquireVsCodeApi();
  const state = Object.assign({ filter: '', track: '', selected: null, drafts: {}, choices: {} }, vscode.getState() || {});
  if (!state.choices) state.choices = {};
  const filter = document.getElementById('filter');
  const track = document.getElementById('track');
  const top = document.getElementById('top');
  const board = document.getElementById('board');
  const total = document.getElementById('total');
  const errorBox = document.getElementById('error');
  const detailBox = document.getElementById('detail');
  const viewer = document.getElementById('viewer');
  const viewerImage = document.getElementById('viewer-image');
  const pictures = new Map();
  const notes = new Map();
  let data = null;
  let shownCard = null;
  let scrollBack = 0;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function save() {
    vscode.setState(state);
  }

  function cardsOf(board) {
    return board ? board.sections.flatMap((s) => s.cards) : [];
  }

  function cards() {
    return cardsOf(data);
  }

  function findCard(number) {
    return cards().find((c) => c.number === number) || null;
  }

  function matches(card) {
    if (state.track && card.track !== state.track) return false;
    const words = state.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = ('#' + card.number + ' ' + card.title + ' ' + card.tags.join(' ') + ' ' + card.last).toLowerCase();
    return words.every((word) => (/^#\d+$/.test(word) ? Number(word.slice(1)) === card.number : hay.includes(word)));
  }

  function visible() {
    return data ? data.sections.filter((s) => !s.folded).flatMap((s) => s.cards.filter(matches)) : [];
  }

  function choose(number) {
    if (state.selected === null) scrollBack = window.scrollY;
    state.selected = number;
    render();
    window.scrollTo(0, 0);
  }

  function back() {
    state.selected = null;
    render();
    window.scrollTo(0, scrollBack);
  }

  function step(by) {
    const list = visible();
    const at = list.findIndex((c) => c.number === state.selected);
    if (at < 0 || !list[at + by]) return;
    choose(list[at + by].number);
  }

  function row(card) {
    const item = el('li', 'card status-' + card.status);
    item.title = card.last;
    item.tabIndex = 0;
    item.append(el('span', 'number', '#' + card.number), el('span', 'title', card.title));
    if (card.answered) item.append(el('span', 'answered', 'answered'));
    if (card.images.length) item.append(el('span', 'picture-count', card.images.length + (card.images.length === 1 ? ' picture' : ' pictures')));
    if (card.tags.length) item.append(el('span', 'tags', card.tags.join(' / ')));
    if (card.after.length) item.append(el('span', 'after', 'after ' + card.after.map((n) => '#' + n).join(', ')));
    item.addEventListener('click', () => choose(card.number));
    item.addEventListener('keydown', (event) => { if (event.key === 'Enter') choose(card.number); });
    return item;
  }

  function link(text, onClick) {
    const node = el('a', 'link', text);
    node.href = '#';
    node.addEventListener('click', (event) => { event.preventDefault(); onClick(); });
    return node;
  }

  function inline(text) {
    const box = document.createDocumentFragment();
    text.split(/(`[^`]+`|\*\*[^*]+\*\*|#\d+\b)/).forEach((part) => {
      if (/^`[^`]+`$/.test(part)) {
        const inner = part.slice(1, -1);
        if (/^[\w./-]+\.\w{2,5}$/.test(inner) && inner.includes('/')) {
          const code = el('code');
          code.append(link(inner, () => vscode.postMessage({ type: 'open', file: inner })));
          box.append(code);
        } else box.append(el('code', '', inner));
      } else if (/^\*\*[^*]+\*\*$/.test(part)) box.append(el('strong', '', part.slice(2, -2)));
      else if (/^#\d+$/.test(part) && findCard(Number(part.slice(1)))) box.append(link(part, () => choose(Number(part.slice(1)))));
      else if (part) box.append(document.createTextNode(part));
    });
    return box;
  }

  function body(text) {
    const box = el('div', 'body');
    let list = null;
    text.split('\n').forEach((line) => {
      if (/^\s*-\s+/.test(line)) {
        if (!list) box.append(list = el('ul', 'body-list'));
        const item = el('li');
        const content = line.replace(/^\s*-\s+/, '');
        if (/^\d{4}-\d\d-\d\d: the user, on the board:/.test(content)) item.className = 'from-user';
        item.append(inline(content));
        list.append(item);
        return;
      }
      list = null;
      if (!line.trim()) return;
      const heading = line.match(/^#+\s+(.*)$/);
      const node = heading ? el('h3', '', heading[1]) : el('p');
      if (!heading) node.append(inline(line));
      box.append(node);
    });
    return box;
  }

  function gallery(card) {
    const box = el('div', 'pictures');
    const known = pictures.get(card.number);
    if (!known) {
      box.append(el('div', 'empty', 'Loading ' + card.images.length + (card.images.length === 1 ? ' picture…' : ' pictures…')));
      vscode.postMessage({ type: 'pictures', number: card.number });
      return box;
    }
    known.forEach((picture) => {
      const figure = el('figure', picture.src ? 'picture' : 'picture missing');
      if (picture.src) {
        const image = el('img');
        image.src = picture.src;
        image.alt = picture.path;
        image.title = 'Click to see it full size';
        image.addEventListener('click', () => { viewerImage.src = picture.src; viewer.hidden = false; });
        figure.append(image);
        const caption = el('figcaption');
        caption.append(link(picture.path, () => vscode.postMessage({ type: 'open', file: picture.path })));
        figure.append(caption);
      } else figure.append(el('figcaption', '', 'not in this checkout: ' + picture.path));
      box.append(figure);
    });
    return box;
  }

  const QUESTION = /^## Question( \(several\))?: *(.+)$/;
  const RECOMMENDED = /\s*\(recommended\)\s*/i;

  function questionsOf(text) {
    const questions = [];
    const rest = [];
    let current = null;
    for (const line of text.split('\n')) {
      const head = line.match(QUESTION);
      if (head) {
        current = { text: head[2].trim(), several: Boolean(head[1]), options: [] };
        questions.push(current);
        continue;
      }
      if (current && /^#{1,2} /.test(line)) current = null;
      if (!current) {
        rest.push(line);
        continue;
      }
      const option = line.match(/^- +(.+?)(?:: +(.*))?$/);
      if (option) {
        const recommended = RECOMMENDED.test(option[1]);
        current.options.push({ label: option[1].replace(RECOMMENDED, ' ').trim(), about: option[2] || '', recommended });
      }
    }
    return { questions: questions.filter((q) => q.options.length), rest: rest.join('\n') };
  }

  function choicesOf(card) {
    return state.choices[card.number] || (state.choices[card.number] = {});
  }

  function questionBox(card, question, at) {
    const box = el('fieldset', 'question');
    box.append(el('legend', '', question.text + (question.several ? ' (pick any)' : '')));
    const picked = () => choicesOf(card)[at] || [];
    const buttons = [];
    question.options.forEach((option) => {
      const button = el('button', 'option');
      const label = el('span', 'option-label', option.label);
      button.append(label);
      if (option.recommended) button.append(el('span', 'recommended', 'recommended'));
      if (option.about) button.append(el('span', 'option-about', option.about));
      button.addEventListener('click', () => {
        const now = picked();
        const has = now.includes(option.label);
        choicesOf(card)[at] = question.several ? (has ? now.filter((l) => l !== option.label) : now.concat(option.label)) : (has ? [] : [option.label]);
        save();
        buttons.forEach(([b, o]) => b.classList.toggle('picked', picked().includes(o.label)));
      });
      button.classList.toggle('picked', picked().includes(option.label));
      buttons.push([button, option]);
      box.append(button);
    });
    return box;
  }

  function replyBox(card) {
    const box = el('section', 'reply');
    box.append(el('h3', '', 'Your answer'));
    const { questions } = questionsOf(card.body);
    questions.forEach((question, at) => box.append(questionBox(card, question, at)));
    const answers = () => questions.map((q, at) => {
      const picked = choicesOf(card)[at] || [];
      return picked.length ? q.text + ' ' + picked.join(', ') + '.' : '';
    }).filter(Boolean).join(' ');
    const text = el('textarea');
    text.rows = 4;
    text.placeholder = 'Write what you think, decide or want changed. Ctrl+Enter sends. It is written in the card\'s log for the next session.';
    text.value = state.drafts[card.number] || '';
    text.addEventListener('input', () => { state.drafts[card.number] = text.value; save(); });
    const buttons = el('div', 'reply-buttons');
    const note = el('span', 'reply-note', notes.get(card.number) || '');
    const send = (words) => {
      const whole = [answers(), words.trim()].filter(Boolean).join(' ');
      if (!whole) return;
      note.textContent = 'Writing…';
      delete state.choices[card.number];
      save();
      vscode.postMessage({ type: 'reply', number: card.number, text: whole });
    };
    const good = el('button', 'secondary', 'Looks good');
    good.title = 'Sends "Looks good." as your answer';
    good.addEventListener('click', () => send('Looks good.' + (text.value.trim() ? ' ' + text.value.trim() : '')));
    const sendButton = el('button', '', 'Send');
    sendButton.addEventListener('click', () => send(text.value));
    text.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send(text.value); });
    buttons.append(good, sendButton, note);
    box.append(text, buttons);
    return box;
  }

  function detail(card) {
    detailBox.replaceChildren();
    const head = el('div', 'detail-head');
    const backButton = el('button', 'secondary', '← Board');
    backButton.title = 'Back to the board (Esc)';
    backButton.addEventListener('click', back);
    const list = visible();
    const at = list.findIndex((c) => c.number === card.number);
    const previous = el('button', 'secondary', '‹');
    previous.title = 'Previous card (Alt+Left)';
    previous.disabled = at <= 0;
    previous.addEventListener('click', () => step(-1));
    const next = el('button', 'secondary', '›');
    next.title = 'Next card (Alt+Right)';
    next.disabled = at < 0 || at >= list.length - 1;
    next.addEventListener('click', () => step(1));
    const openButton = el('button', 'secondary', 'Edit the file');
    openButton.title = card.file;
    openButton.addEventListener('click', () => vscode.postMessage({ type: 'open', file: card.file }));
    head.append(backButton, previous, next, el('span', 'spacer'), openButton);
    detailBox.append(head);
    const name = el('h2');
    name.append(el('span', 'number', '#' + card.number), document.createTextNode(card.title));
    detailBox.append(name);
    const facts = [card.status, card.where === 'you' ? 'waiting on you' : card.where].concat(card.tags).filter(Boolean).join(' / ');
    const line = el('div', 'tags', facts);
    if (card.after.length) line.append(el('span', 'after', ' · after ' + card.after.map((n) => '#' + n).join(', ')));
    if (card.answered) line.append(el('span', 'answered', 'answered'));
    detailBox.append(line);
    if (!card.finished) detailBox.append(replyBox(card));
    const parts = questionsOf(card.body).rest.split(/^## Log\s*$/m);
    detailBox.append(body(parts[0]));
    if (card.images.length) detailBox.append(gallery(card));
    if (parts.length > 1) detailBox.append(body(['## Log'].concat(parts.slice(1)).join('\n')));
  }

  function section(title, list, collapsed) {
    const shown = list.filter(matches);
    const box = el('details', 'section');
    box.open = !collapsed;
    const summary = el('summary');
    summary.append(el('span', 'heading', title), el('span', 'count', shown.length === list.length ? String(list.length) : shown.length + ' of ' + list.length));
    box.append(summary);
    const items = el('ul');
    if (shown.length) shown.forEach((card) => items.append(row(card)));
    else items.append(el('li', 'empty', 'nothing'));
    box.append(items);
    return box;
  }

  function tracks() {
    const all = new Set(cards().map((c) => c.track).filter(Boolean));
    const current = state.track;
    while (track.options.length > 1) track.remove(1);
    [...all].sort().forEach((name) => track.append(new Option(name, name)));
    track.value = all.has(current) ? current : '';
    state.track = track.value;
  }

  function table(shown) {
    const box = el('details', 'section');
    box.open = true;
    const summary = el('summary');
    summary.append(el('span', 'heading', shown.title));
    box.append(summary);
    const grid = el('table', 'stage-table');
    const head = el('tr');
    [shown.corner].concat(shown.columns).forEach((name) => head.append(el('th', '', name)));
    grid.append(head);
    shown.rows.forEach((row) => {
      const line = el('tr');
      [row.name].concat(row.marks).forEach((mark) => line.append(el('td', '', mark)));
      grid.append(line);
    });
    box.append(grid);
    return box;
  }

  function listView() {
    const opened = new Map([...board.querySelectorAll('details.folded')].map((node) => [node.dataset.title, node.open]));
    board.replaceChildren();
    total.textContent = data.open + ' open · next #' + data.next;
    data.sections.forEach((s) => {
      const box = section(s.title, s.cards, s.folded && !opened.get(s.title));
      if (s.folded) {
        box.classList.add('folded');
        box.dataset.title = s.title;
      }
      board.append(box);
    });
    data.tables.forEach((shown) => board.append(table(shown)));
    data.notes.forEach((note) => board.append(el('p', 'note', note)));
    if (data.problems.length) {
      const box = el('div', 'problems');
      data.problems.forEach((p) => box.append(el('div', '', 'problem: ' + p)));
      board.append(box);
    }
  }

  function render() {
    save();
    if (!data) return;
    const card = state.selected === null ? null : findCard(state.selected);
    if (!card) state.selected = null;
    top.hidden = Boolean(card);
    board.hidden = Boolean(card);
    detailBox.hidden = !card;
    if (card) {
      const typing = document.activeElement && document.activeElement.tagName === 'TEXTAREA';
      if (!(typing && shownCard === card.number)) detail(card);
      shownCard = card.number;
    } else {
      shownCard = null;
      listView();
    }
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message.type === 'pictures') {
      pictures.set(message.number, message.pictures);
      if (state.selected === message.number) { shownCard = null; render(); }
      return;
    }
    if (message.type === 'replied') {
      if (message.error) notes.set(message.number, 'Not written: ' + message.error);
      else {
        notes.set(message.number, 'Written in the card\'s log.');
        delete state.drafts[message.number];
      }
      if (state.selected === message.number) { shownCard = null; document.activeElement.blur(); render(); }
      return;
    }
    errorBox.hidden = !message.error;
    errorBox.textContent = message.error || '';
    if (message.data) {
      const before = data;
      data = message.data;
      if (before) cards().forEach((c) => { const old = cardsOf(before).find((o) => o.number === c.number); if (old && old.images.join('\n') !== c.images.join('\n')) pictures.delete(c.number); });
      tracks();
    }
    if (message.card !== undefined && findCard(message.card)) {
      state.selected = message.card;
      shownCard = null;
    }
    render();
  });

  filter.value = state.filter;
  filter.addEventListener('input', () => { state.filter = filter.value; render(); });
  track.addEventListener('change', () => { state.track = track.value; render(); });
  viewer.addEventListener('click', () => { viewer.hidden = true; });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !viewer.hidden) { viewer.hidden = true; return; }
    if (state.selected === null) return;
    if (event.key === 'Escape' && document.activeElement.tagName !== 'TEXTAREA') back();
    if (event.altKey && event.key === 'ArrowLeft') step(-1);
    if (event.altKey && event.key === 'ArrowRight') step(1);
  });
  document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
  vscode.postMessage({ type: 'ready' });
})();
