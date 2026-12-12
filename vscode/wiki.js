const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const { CONFIG } = require('./project');
const { bodyMarkup, readIcons, readPages, readSettings, slug } = require('./pages');

const HOME = 'README.md';

function hasWiki(project) {
  if (!project || !project.wiki) return false;
  const wiki = path.join(project.root, project.wiki);
  return fs.existsSync(wiki) && fs.statSync(wiki).isDirectory();
}

class Wiki {
  constructor(context, project) {
    this.context = context;
    this.panel = null;
    this.pages = [];
    this.settings = {};
    this.timer = null;
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
    this.status.command = 'wiki.open';
    this.status.tooltip = 'Open the wiki';
    context.subscriptions.push(this.status);
    this.root = hasWiki(project) ? project.root : null;
    this.folder = this.root ? project.wiki.replace(/[\\/]+$/, '') : null;
    if (!this.root) return;
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(this.root, this.folder + '/**'));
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

  refresh() {
    if (!this.root) return;
    try {
      this.pages = readPages(this.root, this.folder);
      this.settings = readSettings(this.root, this.folder);
      this.icons = readIcons(this.root, this.settings);
      this.error = null;
      this.status.text = '$(book) Wiki ' + this.pages.length;
    } catch (error) {
      this.error = error.message;
      this.status.text = '$(warning) Wiki';
    }
    this.status.show();
    this.post();
  }

  post(page) {
    if (this.panel) this.panel.webview.postMessage({ type: 'pages', pages: this.pages, icons: this.icons, settings: this.settings, folder: this.folder, error: this.error, home: HOME, page });
  }

  openFile(relative, inWiki) {
    const base = inWiki ? path.join(this.root, this.folder) : this.root;
    const full = path.resolve(base, relative);
    const back = path.relative(this.root, full);
    if (back.startsWith('..') || path.isAbsolute(back) || !fs.existsSync(full)) {
      vscode.window.showWarningMessage('Wiki: no file ' + relative);
      return;
    }
    vscode.commands.executeCommand('vscode.open', vscode.Uri.file(full), { viewColumn: vscode.ViewColumn.Beside, preview: true });
  }

  async newPage(folder) {
    if (!this.root) return;
    const title = await vscode.window.showInputBox({ prompt: 'Title of the new page' + (folder ? ' in ' + folder + '/' : ''), validateInput: (words) => (slug(words) ? null : 'A title needs a letter or a digit') });
    if (!title) return;
    const file = (folder ? folder + '/' : '') + slug(title) + '.md';
    const full = path.join(this.root, this.folder, file);
    if (!fs.existsSync(full)) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, '# ' + title.trim() + '\n\n', 'utf8');
    }
    this.pages = readPages(this.root, this.folder);
    this.post(file);
    this.openFile(file, true);
  }

  open(page) {
    if (!this.root) {
      vscode.window.showWarningMessage('Wiki: no wiki folder found (the "wiki" key of ' + CONFIG + ', or the setting studio.wiki).');
      return;
    }
    if (page) {
      const file = page.replace(/^\/+/, '').replace(/\.md$/, '') + '.md';
      const known = this.pages.some((each) => each.file === file);
      if (!known) vscode.window.showWarningMessage('Wiki: no page ' + page);
      page = known ? file : undefined;
    }
    if (this.panel) {
      this.panel.reveal();
      if (page) this.post(page);
      return;
    }
    const media = vscode.Uri.file(path.join(this.context.extensionPath, 'media'));
    const repository = vscode.Uri.file(this.root);
    this.panel = vscode.window.createWebviewPanel('wiki', 'Wiki', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media, repository] });
    this.panel.webview.html = this.html(this.panel.webview, media, repository);
    this.panel.webview.onDidReceiveMessage((message) => {
      if (message.type === 'ready') this.post(page);
      if (message.type === 'refresh') this.refresh();
      if (message.type === 'edit') this.openFile(message.file, true);
      if (message.type === 'open') this.openFile(message.file, false);
      if (message.type === 'new') this.newPage(message.folder);
      if (message.type === 'copy') vscode.env.clipboard.writeText(message.text).then(() => vscode.window.setStatusBarMessage('Copied', 1500));
      if (message.type === 'web' && /^https?:/.test(message.href)) vscode.env.openExternal(vscode.Uri.parse(message.href));
    });
    this.panel.onDidDispose(() => { this.panel = null; });
  }

  html(webview, media, repository) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'wiki.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(media, 'wiki.css'));
    const pictures = webview.asWebviewUri(repository);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
<title>Wiki</title>
</head>
${bodyMarkup(pictures)}
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}

module.exports = { Wiki };
