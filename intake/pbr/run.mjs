import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { projectConfig } from '../../config.mjs';

const PYTHON = process.env.STUDIO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const PACKAGES = { numpy: 'numpy', scipy: 'scipy', PIL: 'pillow' };

export async function contentFolder(...parts) {
  const root = process.env.STUDIO_PROJECT;
  const { content } = await projectConfig(root);
  if (!content) throw new Error(`the project's studio.config.mjs names no content folder (content: '<folder>')`);
  return join(resolve(root ?? '.', content), ...parts);
}

export function runPython(script, job, modules) {
  const missing = modules.filter((module) => {
    const check = spawnSync(PYTHON, ['-c', `import ${module}`], { stdio: 'ignore' });
    if (check.error) throw new Error(`no Python found as ${PYTHON}: install Python 3, or set STUDIO_PYTHON to one`);
    return check.status !== 0;
  });
  if (missing.length) throw new Error(`${PYTHON} lacks ${missing.join(', ')}: pip install ${missing.map((module) => PACKAGES[module]).join(' ')}, or set STUDIO_PYTHON to a Python that has them`);
  const run = spawnSync(PYTHON, [script, JSON.stringify(job)], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`${script} stopped (exit ${run.status})`);
  return JSON.parse(run.stdout);
}

export function failing(name, work) {
  return work().catch((error) => {
    console.error(`${name}: ${error.message}`);
    process.exitCode = 1;
  });
}
