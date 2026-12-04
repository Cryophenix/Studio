const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const CONFIG = 'studio.config.mjs';

function studioOf(root) {
  if (fs.existsSync(path.join(root, 'studio', 'tools', 'board.py'))) return path.join(root, 'studio');
  if (fs.existsSync(path.join(root, 'tools', 'board.py')) && fs.existsSync(path.join(root, 'vscode', 'package.json'))) return root;
  return null;
}

async function readConfig(root) {
  const file = path.join(root, CONFIG);
  if (!fs.existsSync(file)) return {};
  const loaded = await import(pathToFileURL(file).href + '?at=' + fs.statSync(file).mtimeMs);
  return loaded.default || {};
}

function boardOf(config, settings, isStudio) {
  const given = config.board || settings.get('board') || (isStudio ? 'board' : '');
  if (!given) return null;
  const place = typeof given === 'string' ? { cards: given } : given;
  return {
    cards: place.cards,
    out: place.out || settings.get('boardOut') || 'BOARD.md',
    later: place.later || settings.get('later') || '',
  };
}

async function findProject() {
  for (const folder of vscode.workspace.workspaceFolders || []) {
    const root = folder.uri.fsPath;
    const studio = studioOf(root);
    if (!studio) continue;
    const settings = vscode.workspace.getConfiguration('studio', folder.uri);
    let config = {};
    let error = null;
    try {
      config = await readConfig(root);
    } catch (failure) {
      error = CONFIG + ' could not be read: ' + failure.message;
    }
    const wiki = config.wiki || settings.get('wiki') || '';
    return { root, studio, board: boardOf(config, settings, studio === root), wiki, error };
  }
  return null;
}

module.exports = { CONFIG, findProject };
