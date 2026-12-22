import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { HOST, SERVICE_PORT } from './browser.mjs';

const CARD_QUERY = ['temperature.gpu', 'power.draw', 'utilization.gpu', 'clocks.gr'];
export const CARD_LIMITS = { hotC: 80, watts: 120, wattSamples: 2, falseWatts: 250 };
const CARD_WARM = { slowC: 75, coolC: 70 };
const CARD_EVERY_MS = 500;
const round = (v) => Math.round(v * 10) / 10;

function stopService(reason) {
  return new Promise((done) => {
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/stop', method: 'POST' }, (reply) => { reply.resume(); reply.on('end', done); });
    ask.on('error', done);
    ask.end(JSON.stringify({ reason }));
  });
}

function readCard(heard, missing) {
  let rest = '';
  const reader = spawn('nvidia-smi', [`--query-gpu=${CARD_QUERY.join(',')}`, '--format=csv,noheader,nounits', `-lms=${CARD_EVERY_MS}`], { windowsHide: true });
  reader.on('error', missing);
  reader.stdout.setEncoding('utf8');
  reader.stdout.on('data', (chunk) => {
    const lines = (rest + chunk).split(String.fromCharCode(10));
    rest = lines.pop();
    for (const line of lines) {
      const [c, w, load, mhz] = line.split(',').map(Number);
      if ([c, w].every(Number.isFinite)) heard({ at: Date.now(), c, w, load, mhz });
    }
  });
  return () => reader.kill();
}

export function watchCard([hotC, watts] = [CARD_LIMITS.hotC, CARD_LIMITS.watts], log = console.log) {
  const samples = [];
  let tripped = null, overWatts = 0;
  const stopReading = readCard((sample) => {
    const { c, w } = sample;
    samples.push(sample);
    overWatts = w > watts ? overWatts + 1 : 0;
    if (tripped || (c <= hotC && overWatts < CARD_LIMITS.wattSamples)) return;
    tripped = `the card reached ${c} C and ${w} W, past ${hotC} C or ${watts} W: the shot service was stopped`;
    log(tripped);
    stopService(`too hot: the card reached ${c} C and ${w} W, past ${hotC} C or ${watts} W, while perf watched it`);
  }, () => log('no nvidia-smi: the card is not read'));
  return { samples, stop: () => { stopReading(); return tripped; } };
}

export function watchHeat({ log, tooHot, cooled }) {
  let stopReading = null, missing = false, warm = false, tripped = false;
  const heard = ({ c }) => {
    if (tripped) return;
    if (c > CARD_LIMITS.hotC) {
      tripped = true;
      tooHot(`too hot: the card reached ${c} C, past ${CARD_LIMITS.hotC} C, while pages were drawn`);
    } else if (!warm && c >= CARD_WARM.slowC) {
      warm = true;
      log(`the card is at ${c} C: no second page beside a running one until it is under ${CARD_WARM.coolC} C`);
    } else if (warm && c < CARD_WARM.coolC) {
      warm = false;
      log(`the card is back at ${c} C: pages draw side by side again`);
      cooled();
    }
  };
  const quit = () => {
    stopReading?.();
    stopReading = null;
  };
  return {
    get warm() {
      return warm;
    },
    drawing(on) {
      if (!on) return quit();
      if (stopReading || missing) return;
      stopReading = readCard(heard, () => {
        missing = true;
        stopReading = null;
        log('no nvidia-smi: the heat of the card is not read while pages draw');
      });
    },
    quit,
  };
}

export function cardDuring(samples, from, to) {
  const inside = samples.filter((s) => s.at >= from && s.at <= to && s.w < CARD_LIMITS.falseWatts);
  if (!inside.length) return null;
  const avg = (key) => round(inside.reduce((t, s) => t + s[key], 0) / inside.length);
  const most = (key) => Math.max(...inside.map((s) => s[key]));
  return { samples: inside.length, wattsAvg: avg('w'), wattsMost: most('w'), tempAvg: avg('c'), tempMost: most('c'), loadAvg: avg('load'), mhzAvg: avg('mhz') };
}

export const cardWords = (c) => (c ? `card ${c.wattsAvg} W (most ${c.wattsMost}), ${c.tempAvg} C (most ${c.tempMost}), load ${c.loadAvg} %, ${Math.round(c.mhzAvg)} MHz` : 'card not read');
