const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Wiki } = require('./wiki');
const { CONFIG, findProject } = require('./project');

const PYTHONS = ['python3', 'python', 'py'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

function allCards(data) {
  return data ? data.sections.flatMap((s) => s.cards) : [];
}

function insideRoot(root, relative) {
  if (typeof relative !== 'string') return null;
  const full = path.resolve(root, relative);
  const back = path.relative(root, full);
  if (back.startsWith('..') || path.isAbsolute(back)) return null;
  return full;
}

function pictureFile(root, relative) {
  const full = insideRoot(root, relative);
  return full && MIME[path.extname(full).toLowerCase()] && fs.existsSync(full) ? full : null;
}

function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function writeReply(file, text) {
  const card = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const match = card.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error('the card has no front matter');
  const front = match[1].split('\n').filter((line) => !line.startsWith('answered:'));
  front.push('answered: yes');
  let body = match[2].replace(/\s+$/, '');
  if (!/^## Log$/m.test(body)) body += '\n\n## Log';
  body += '\n- ' + today() + ': the user, on the board: ' + text.replace(/\s*\n\s*/g, ' ').trim() + '\n';
  fs.writeFileSync(file, '---\n' + front.join('\n') + '\n---\n' + body, 'utf8');
}

function boardArgs(project, extra) {
  const { cards, out, later } = project.board;
  return [path.join(project.studio, 'tools', 'board.py'), '--cards', cards, '--out', out, ...(later ? ['--later', later] : []), ...extra];
}

function runBoard(project, args, index = 0) {
  return new Promise((resolve, reject) => {
    if (index >= PYTHONS.length) return reject(new Error('No python found (tried ' + PYTHONS.join(', ') + ').'));
    execFile(PYTHONS[index], boardArgs(project, args), { cwd: project.root, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && (error.code === 'ENOENT' || /was not found|not recognized/i.test(stderr || ''))) return resolve(runBoard(project, args, index + 1));
      if (error && !args.length && error.code === 1) return resolve(stdout);
      if (error) return reject(new Error((stderr || error.message).trim()));
      resolve(stdout);
    });
  });
}

async function readBoard(project) {
  const stdout = await runBoard(project, ['--json']);
  try {
    return JSON.parse(stdout);
  } catch (parseError) {
    throw new Error('board.py --json did not print JSON: ' + parseError.message);
  }
}

class Board {
  constructor(context, project) {
    this.context = context;
    this.project = project && project.board ? project : null;
    this.root = this.project ? this.project.root : null;
    this.panel = null;
    this.data = null;
    this.error = null;
    this.timer = null;
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.status.command = 'board.open';
    this.status.tooltip = 'Open the board';
    context.subscriptions.push(this.status);
    if (!this.project) return;
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(this.root, this.project.board.cards + '/**'));
    const later = () => this.refreshSoon();
    watcher.onDidChange(later);
    watcher.onDidCreate(later);
    watcher.onDidDelete(later);
    context.subscriptions.push(watcher);
    this.refresh();
  }

  refreshSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 300);
  }

  async refresh() {
    if (!this.project) return;
    try {
      this.data = await readBoard(this.project);
      this.error = this.project.error;
      this.status.text = '$(checklist) Board ' + this.data.open;
    } catch (error) {
      this.error = error.message;
      this.status.text = '$(warning) Board';
    }
    this.status.show();
    this.post();
  }

  post(card) {
    if (this.panel) this.panel.webview.postMessage({ type: 'board', data: this.data, error: this.error, card });
  }

  card(number) {
    return allCards(this.data).find((c) => c.number === number) || null;
  }

  pictures(number) {
    const card = this.card(number);
    const pictures = (card ? card.images : []).map((relative) => {
      const full = pictureFile(this.root, relative);
      if (!full) return { path: relative, src: null };
      const mime = MIME[path.extname(full).toLowerCase()];
      return { path: relative, src: 'data:' + mime + ';base64,' + fs.readFileSync(full).toString('base64') };
    });
    this.panel.webview.postMessage({ type: 'pictures', number, pictures });
  }

  async reply(number, text) {
    const card = this.card(number);
    if (!card || typeof text !== 'string' || !text.trim()) return;
    try {
      writeReply(path.join(this.root, card.file), text);
      await runBoard(this.project, []);
      this.panel.webview.postMessage({ type: 'replied', number });
    } catch (error) {
      this.panel.webview.postMessage({ type: 'replied', number, error: error.message });
    }
    this.refresh();
  }

  openFile(relative) {
    const full = insideRoot(this.root, relative);
    if (full && fs.existsSync(full)) vscode.commands.executeCommand('vscode.open', vscode.Uri.file(full), { viewColumn: vscode.ViewColumn.Beside, preview: true });
  }

  open(card) {
    if (!this.project) {
      vscode.window.showWarningMessage('Board: no workspace folder holds the Studio with a board (the "board" key of ' + CONFIG + ', or the setting studio.board).');
      return;
    }
    if (card !== undefined && !this.card(card)) {
      vscode.window.showWarningMessage('Board: no card ' + card);
      card = undefined;
    }
    if (this.panel) {
      this.panel.reveal();
      if (card !== undefined) this.post(card);
      return;
    }
    const media = vscode.Uri.file(path.join(this.context.extensionPath, 'media'));
    this.panel = vscode.window.createWebviewPanel('board', 'Board', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] });
    this.panel.webview.html = this.html(this.panel.webview, media);
    this.panel.webview.onDidReceiveMessage((message) => {
      if (message.type === 'ready') this.post(card);
      if (message.type === 'refresh') this.refresh();
      if (message.type === 'pictures') this.pictures(message.number);
      if (message.type === 'reply') this.reply(message.number, message.text);
      if (message.type === 'open') this.openFile(message.file);
    });
    this.panel.onDidDispose(() => { this.panel = null; });
  }

  html(webview, media) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'board.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(media, 'board.css'));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
<title>Board</title>
</head>
<body>
<header id="top">
<span id="total"></span>
<input id="filter" type="search" placeholder="Filter: words or #number">
<select id="track"><option value="">All tracks</option></select>
<button id="refresh" title="Refresh">Refresh</button>
</header>
<div id="error" hidden></div>
<main id="board"></main>
<article id="detail" hidden></article>
<div id="viewer" hidden><img id="viewer-image" alt=""></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}

async function activate(context) {
  const project = await findProject();
  const board = new Board(context, project);
  const wiki = new Wiki(context, project);
  context.subscriptions.push(
    vscode.commands.registerCommand('board.open', () => board.open()),
    vscode.commands.registerCommand('board.refresh', () => board.refresh()),
    vscode.commands.registerCommand('wiki.open', () => wiki.open()),
    vscode.commands.registerCommand('wiki.refresh', () => wiki.refresh()),
    vscode.commands.registerCommand('wiki.new', () => wiki.newPage('')),
    vscode.window.registerUriHandler({
      handleUri(uri) {
        const asked = new URLSearchParams(uri.query);
        if (uri.path === '/wiki') wiki.open(asked.get('page') || undefined);
        else if (uri.path === '/board') board.open(asked.has('card') ? Number(asked.get('card')) : undefined);
        else vscode.window.showWarningMessage('Studio: a link opens /wiki?page=<page> or /board?card=<number>, not ' + uri.path);
      },
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
