const MOST_HELD = 2 ** 26;
let module = null, loaded = null;

function compiled() {
  const { readFileSync } = process.getBuiltinModule('node:fs'), { setFlagsFromString } = process.getBuiltinModule('node:v8'), bytes = readFileSync(new URL('./kernels.wasm', import.meta.url));
  for (const flag of ['--no-liftoff', '--no-wasm-lazy-compilation']) setFlagsFromString(flag);
  const made = new WebAssembly.Module(bytes);
  for (const flag of ['--liftoff', '--wasm-lazy-compilation']) setFlagsFromString(flag);
  return made;
}

const bytesOf = (values) => new Uint8Array(values.buffer, values.byteOffset, values.byteLength);

export function withKernels(work) {
  loaded ??= new WebAssembly.Instance((module ??= compiled())).exports;
  const { memory, reserve, release, ...kernels } = loaded;
  release();
  const room = (bytes) => reserve(bytes) >>> 0;
  const put = (values, at = room(values.byteLength)) => {
    new Uint8Array(memory.buffer).set(bytesOf(values), at);
    return at;
  };
  const taken = (at, result) => {
    bytesOf(result).set(new Uint8Array(memory.buffer, at, result.byteLength));
    return result;
  };
  const copied = (from, to, bytes) => new Uint8Array(memory.buffer).copyWithin(to, from, from + bytes);
  const result = work({ kernels, room, put, taken, copied });
  if (memory.buffer.byteLength > MOST_HELD) loaded = null;
  return result;
}

export const runKernel = (name, ...given) => withKernels(({ kernels, room, put, taken }) => {
  const result = given.pop(), at = given.map((value) => (ArrayBuffer.isView(value) ? put(value) : value)), to = room(result.byteLength);
  kernels[name](...at, to);
  return taken(to, result);
});
