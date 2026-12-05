import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { HOST, SERVICE_PORT } from './browser.mjs';

const CARD_QUERY = ['temperature.gpu', 'power.draw', 'utilization.gpu', 'clocks.gr'];
export const CARD_LIMITS = { hotC: 80, watts: 120, wattSamples: 2, falseWatts: 250 };
const CARD_EVERY_MS = 500;
const round = (v) => Math.round(v * 10) / 10;

function stopService() {
  return new Promise((done) => {
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/stop', method: 'POST' }, (reply) => { reply.resume(); reply.on('end', done); });
    ask.on('error', done);
    ask.end();
  });
}

export function watchCard([hotC, watts] = [CARD_LIMITS.hotC, CARD_LIMITS.watts], log = console.log) {
  const samples = [];
  let tripped = null, rest = '', overWatts = 0;
  const reader = spawn('nvidia-smi', [`--query-gpu=${CARD_QUERY.join(',')}`, '--format=csv,noheader,nounits', `-lms=${CARD_EVERY_MS}`], { windowsHide: true });
  reader.on('error', () => log('no nvidia-smi: the card is not read'));
  reader.stdout.setEncoding('utf8');
  reader.stdout.on('data', (chunk) => {
    const lines = (rest + chunk).split(String.fromCharCode(10));
    rest = lines.pop();
    for (const line of lines) {
      const [c, w, load, mhz] = line.split(',').map(Number);
      if (![c, w].every(Number.isFinite)) continue;
      samples.push({ at: Date.now(), c, w, load, mhz });
      overWatts = w > watts ? overWatts + 1 : 0;
      if (tripped || (c <= hotC && overWatts < CARD_LIMITS.wattSamples)) continue;
      tripped = `the card reached ${c} C and ${w} W, past ${hotC} C or ${watts} W: the shot service was stopped`;
      log(tripped);
      stopService();
    }
  });
  return { samples, stop: () => { reader.kill(); return tripped; } };
}

export function cardDuring(samples, from, to) {
  const inside = samples.filter((s) => s.at >= from && s.at <= to && s.w < CARD_LIMITS.falseWatts);
  if (!inside.length) return null;
  const avg = (key) => round(inside.reduce((t, s) => t + s[key], 0) / inside.length);
  const most = (key) => Math.max(...inside.map((s) => s[key]));
  return { samples: inside.length, wattsAvg: avg('w'), wattsMost: most('w'), tempAvg: avg('c'), tempMost: most('c'), loadAvg: avg('load'), mhzAvg: avg('mhz') };
}

export const cardWords = (c) => (c ? `card ${c.wattsAvg} W (most ${c.wattsMost}), ${c.tempAvg} C (most ${c.tempMost}), load ${c.loadAvg} %, ${Math.round(c.mhzAvg)} MHz` : 'card not read');
