import { availableParallelism, totalmem } from 'node:os';
import { isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROLE = 'studio-thread';
const HERE = fileURLToPath(import.meta.url);
const BYTES_A_THREAD = 1.8 * 2 ** 30;

export const cores = () => Math.max(1, Math.min(availableParallelism(), Math.floor(totalmem() / BYTES_A_THREAD)));

export const sharedCopy = (values) => {
  const kept = new values.constructor(new SharedArrayBuffer(values.byteLength));
  kept.set(values);
  return kept;
};

export function threadPool(most = cores()) {
  const waiting = [], idle = [], all = new Set();
  let closed = false;
  const next = () => {
    while (waiting.length && !closed) {
      const worker = idle.pop() ?? (all.size < most ? started() : null);
      if (!worker) return;
      const job = waiting.shift();
      worker.current = job;
      worker.postMessage({ file: job.file, name: job.name, data: job.data });
    }
  };
  const started = () => {
    const worker = new Worker(HERE, { workerData: { role: ROLE } });
    all.add(worker);
    worker.on('message', ({ result, error }) => {
      const { resolve, reject } = worker.current;
      worker.current = null;
      idle.push(worker);
      if (error) reject(Object.assign(new Error(error.message), { stack: error.stack }));
      else resolve(result);
      next();
    });
    worker.on('error', (error) => {
      all.delete(worker);
      worker.current?.reject(error);
      worker.current = null;
      next();
    });
    return worker;
  };
  return {
    size: most,
    run: (file, name, data, { weight = 0 } = {}) => new Promise((resolve, reject) => {
      const job = { file: isAbsolute(String(file)) ? pathToFileURL(String(file)).href : String(file), name, data, weight, resolve, reject }, at = waiting.findIndex((other) => other.weight < weight);
      waiting.splice(at < 0 ? waiting.length : at, 0, job);
      next();
    }),
    close: () => {
      closed = true;
      return Promise.all([...all].map((worker) => worker.terminate()));
    },
  };
}

if (!isMainThread && workerData?.role === ROLE) {
  parentPort.on('message', async ({ file, name, data }) => {
    try {
      const result = await (await import(file))[name](data), moved = new Set();
      const buffers = (value) => {
        if (ArrayBuffer.isView(value)) {
          if (value.buffer instanceof ArrayBuffer && value.byteLength === value.buffer.byteLength) moved.add(value.buffer);
        } else if (Array.isArray(value)) {
          if (typeof value[0] === 'object') value.forEach(buffers);
        } else if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) Object.values(value).forEach(buffers);
      };
      buffers(result);
      parentPort.postMessage({ result }, [...moved]);
    } catch (error) {
      parentPort.postMessage({ error: { message: error.message, stack: error.stack } });
    }
  });
}
