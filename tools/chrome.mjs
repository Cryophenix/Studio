import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { chromium } from 'playwright-core';

const LINUX_CHROME = '/usr/bin/google-chrome';
const WINDOWS_CHROME = '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe';
const WSL_LIBS = '/usr/lib/wsl/lib';
const SOFTWARE = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const CARD = {
  wsl: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist'],
  windows: ['--use-angle=d3d11', '--ignore-gpu-blocklist'],
  linux: ['--enable-gpu', '--ignore-gpu-blocklist'],
  mac: ['--use-angle=metal', '--ignore-gpu-blocklist'],
};
const UNPACED = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];
const QUIET = ['--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars'];
const DEBUG_PORT = 9333;
const CONNECT_TRIES = 30;
const CONNECT_EVERY_MS = 250;

export function machine() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'mac';
  const version = existsSync('/proc/version') ? readFileSync('/proc/version', 'utf8') : '';
  return process.env.WSL_DISTRO_NAME || /microsoft/i.test(version) ? 'wsl' : 'linux';
}

function executableOf(asked, where) {
  const named = process.env.CHROME_PATH ?? (asked === 'windows' ? WINDOWS_CHROME : asked);
  if (named) return named;
  if (where === 'linux' || where === 'wsl') return existsSync(LINUX_CHROME) ? LINUX_CHROME : null;
  return null;
}

export function chromePlan({ gpu = false, headed = false, unpaced = false, shots = {}, where = machine() } = {}) {
  const executable = executableOf(shots.chrome, where);
  const overPort = where === 'wsl' && Boolean(executable?.toLowerCase().endsWith('.exe'));
  const side = overPort ? 'windows' : where;
  const env = {};
  if (gpu && side === 'wsl') {
    Object.assign(env, { GALLIUM_DRIVER: 'd3d12', LD_LIBRARY_PATH: [WSL_LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') });
    if (shots.adapter) env.MESA_D3D12_DEFAULT_ADAPTER_NAME = shots.adapter;
  }
  const args = [...(gpu ? [...QUIET, ...CARD[side]] : SOFTWARE), ...(unpaced ? UNPACED : [])];
  const drawn = !gpu ? 'software (SwiftShader): the same picture on every machine, frame times meaningless'
    : side === 'wsl' ? `the graphics card through Mesa d3d12 under WSL${shots.adapter ? ` (adapter ${shots.adapter})` : ' (the first adapter; shots.adapter names another)'}`
      : overPort ? 'the graphics card, by the Windows Chrome driven from WSL over its debugging port'
        : 'the graphics card';
  return {
    gpu, headed, unpaced, where, overPort, executable, args, env,
    key: [gpu ? 'gpu' : 'software', headed ? 'headed' : 'headless', unpaced ? 'unpaced' : 'paced'].join(' '),
    words: `${drawn}${unpaced ? ', vsync and the frame limit off' : ''}${headed ? ', in a visible window' : ''}`,
    ...(overPort && { port: DEBUG_PORT, portArgs: [`--remote-debugging-port=${DEBUG_PORT}`, '--remote-debugging-address=0.0.0.0', '--user-data-dir=<Windows temp folder>\\studio-chrome', ...(headed ? [] : ['--headless=new']), 'about:blank'] }),
  };
}

export function planLines(plan) {
  const env = Object.entries(plan.env).map(([key, value]) => `${key}=${value}`);
  const command = plan.overPort ? [plan.executable, ...plan.args, ...plan.portArgs] : [plan.executable ?? '<playwright chrome channel>', ...plan.args, ...(plan.headed ? [] : ['--headless'])];
  const shown = (word) => (/[\s"'\\]/.test(word) ? JSON.stringify(word) : word);
  return [
    `chrome: ${plan.words}`,
    `  ${[...env, ...command].map(shown).join(' ')}`,
    ...(plan.overPort ? [`  then driven over http://127.0.0.1:${plan.port} (or the Windows host's address seen from WSL)`] : []),
  ];
}

function windowsTemp() {
  const run = spawnSync('cmd.exe', ['/c', 'echo %TEMP%'], { encoding: 'utf8', cwd: '/mnt/c' });
  return run.status === 0 ? run.stdout.trim() : 'C:\\Windows\\Temp';
}

function windowsHost() {
  const route = spawnSync('ip', ['route', 'show', 'default'], { encoding: 'utf8' }).stdout ?? '';
  return /via (\S+)/.exec(route)?.[1] ?? null;
}

const OPEN_WITHIN_MS = 500;

const open = (host, port) => new Promise((done) => {
  const socket = createConnection({ host, port });
  socket.setTimeout(OPEN_WITHIN_MS, () => { socket.destroy(); done(false); });
  socket.once('connect', () => { socket.destroy(); done(true); });
  socket.once('error', () => done(false));
});

async function overPort(plan) {
  const args = [...plan.args, ...plan.portArgs.map((word) => word.replace('<Windows temp folder>', windowsTemp()))];
  const child = spawn(plan.executable, args, { detached: false, stdio: 'ignore', windowsHide: true });
  const hosts = ['127.0.0.1', windowsHost()].filter(Boolean);
  for (let tries = 0; tries < CONNECT_TRIES; tries++) {
    for (const host of hosts) {
      if (!(await open(host, plan.port))) continue;
      const browser = await chromium.connectOverCDP(`http://${host}:${plan.port}`);
      browser.stopChrome = () => child.kill();
      return browser;
    }
    await new Promise((done) => setTimeout(done, CONNECT_EVERY_MS));
  }
  child.kill();
  spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*studio-chrome*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"], { stdio: 'ignore', cwd: '/mnt/c' });
  throw new Error(`the Windows Chrome's debugging port ${plan.port} cannot be reached from WSL on ${hosts.join(' or ')}: Chrome listens on the Windows 127.0.0.1 only, which WSL reaches only in mirrored networking (wslinfo --networking-mode says which); run the tool from Windows instead`);
}

export async function startChrome(plan) {
  if (plan.overPort) return overPort(plan);
  const env = Object.keys(plan.env).length ? { ...process.env, ...plan.env } : undefined;
  const options = { headless: !plan.headed, args: plan.args, ...(env && { env }) };
  if (plan.executable) return chromium.launch({ ...options, executablePath: plan.executable });
  try {
    return await chromium.launch({ ...options, channel: 'chrome' });
  } catch {
    return chromium.launch(options);
  }
}

export async function stopChrome(browser) {
  await browser.close().catch(() => {});
  browser.stopChrome?.();
}

export const GPU_PROBE = () => {
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) return { renderer: 'no WebGL', vendor: '', timer: false };
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const said = { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), timer: Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? gl.getExtension('EXT_disjoint_timer_query')) };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return said;
};

const SOFTWARE_NAMES = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i;
export const drawnInSoftware = (renderer) => SOFTWARE_NAMES.test(renderer ?? '');
