import { freemem } from 'node:os';
import { flag, numberAs } from '../../tools/cli.mjs';
import { cores } from '../../tools/threads.mjs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const JOBS_A_WORKER = 8;
const MOST_JOBS = 8;
const JOB_BYTES = 1.5 * 2 ** 30;

export const allJobs = () => Math.min(MOST_JOBS, cores());
export const defaultJobs = () => Math.max(1, Math.min(MOST_JOBS, cores() - 1, Math.floor(freemem() / JOB_BYTES)));

export const jobsFlag = () => flag('--jobs <n>', `threads that bake models, place effects and textures at once (default ${defaultJobs()}: the cores less one, one for every 1.5 GB of free memory, at most ${MOST_JOBS}; 1 bakes on this thread)`, { as: numberAs('takes a whole number of threads, at least 1', (n) => Number.isInteger(n) && n >= 1) });

export function threadsFor(count, jobs = defaultJobs(), least = JOBS_A_WORKER) {
  return Math.min(jobs, Math.floor(count / least));
}

export async function runPool(file, role, jobs, threads, runHere, { handedAtOnce = false } = {}) {
  if (threads <= 1) {
    const results = [];
    for (const job of jobs) results.push(await settled(runHere, job));
    return results;
  }
  const results = new Array(jobs.length);
  const taken = new Int32Array(new SharedArrayBuffer(4));
  let next = 0;
  const runShared = () => new Promise((done) => {
    const worker = new Worker(file, { workerData: { role } });
    worker.on('message', ({ at, result, isOver }) => {
      if (!isOver) { results[at] = result; return; }
      worker.terminate();
      done();
    });
    worker.on('error', done);
    worker.postMessage({ jobs, taken });
  });
  const run = () => new Promise((done) => {
    const worker = new Worker(file, { workerData: { role } });
    let current = -1;
    const take = () => {
      if (next >= jobs.length) { worker.terminate(); return done(); }
      current = next++;
      worker.postMessage({ at: current, job: jobs[current] });
    };
    worker.on('message', ({ at, result }) => { results[at] = result; take(); });
    worker.on('error', (error) => {
      if (current >= 0 && results[current] === undefined) results[current] = { error: error.message };
      done();
    });
    take();
  });
  await Promise.all(Array.from({ length: Math.min(threads, jobs.length) }, handedAtOnce ? runShared : run));
  return Array.from(results, (result) => result ?? { error: 'its worker stopped before it' });
}

async function settled(run, job) {
  try {
    return await run(job);
  } catch (error) {
    return { error: error.message };
  }
}

export function serveJobs(role, run) {
  if (isMainThread || workerData?.role !== role) return false;
  for (const name of ['log', 'info', 'warn']) console[name] = () => {};
  parentPort.on('message', async ({ at, job, jobs, taken }) => {
    if (!jobs) return parentPort.postMessage({ at, result: await settled(run, job) });
    for (let one = Atomics.add(taken, 0, 1); one < jobs.length; one = Atomics.add(taken, 0, 1)) parentPort.postMessage({ at: one, result: await settled(run, jobs[one]) });
    parentPort.postMessage({ isOver: true });
  });
  return true;
}
