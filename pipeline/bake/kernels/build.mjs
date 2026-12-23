import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FLAGS = ['--target=wasm32', '-msimd128', '-mbulk-memory', '-O3', '-nostdlib', '-Wall', '-Wl,--no-entry', '-Wl,--strip-all', '-Wl,-z,stack-size=65536', '-o', 'kernels.wasm'];
const cwd = fileURLToPath(new URL('.', import.meta.url)), { status, error } = spawnSync('clang', [...FLAGS, ...readdirSync(cwd).filter((name) => name.endsWith('.c')).sort()], { cwd, stdio: 'inherit' });
if (error) console.error(`clang did not run (${error.message}); it needs the target wasm32 and lld`);
process.exit(status ?? 1);
