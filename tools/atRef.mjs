import { spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROJECT } from '../config.mjs';
import { studioOf, worktreesOf } from './checkouts.mjs';

function git(cwd, ...args) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${(run.stderr || run.stdout).trim()}`);
  return run.stdout.trim();
}

export function refPlan(ref, root = PROJECT.root) {
  const sha = git(root, 'rev-parse', '--verify', `${ref}^{commit}`);
  const top = worktreesOf(root)[0]?.path;
  if (!top) throw new Error(`${root} is not in a git checkout: --at needs one`);
  const folder = join(top, '.claude', 'worktrees', `studio-at-${sha.slice(0, 7)}`);
  const inside = git(root, 'rev-parse', '--show-prefix').replace(/\/$/, '');
  const project = inside ? join(folder, inside) : folder;
  const studio = studioOf(root);
  const steps = [
    { what: `a worktree of ${ref} (${sha.slice(0, 7)})`, cwd: top, command: ['git', 'worktree', 'add', '--detach', folder, sha] },
    ...(studio.submodule ? [{ what: 'its studio/ as that commit pins it', cwd: folder, command: ['git', 'submodule', 'update', '--init', studio.path] }] : []),
    ...(existsSync(join(root, 'package.json')) ? [{ what: "the project's packages, from the store only", cwd: project, command: ['pnpm', 'install', '--offline', '--frozen-lockfile'], soft: true }] : []),
    ...(studio.submodule ? [{ what: "the Studio's packages, from the store only", cwd: join(project, studio.path), command: ['pnpm', 'install', '--offline', '--frozen-lockfile'], soft: true }] : []),
    { what: 'the baked models copied from this checkout, then baked again where that commit differs', cwd: project, copy: [PROJECT.baked, join(project, relative(PROJECT.root, PROJECT.baked))], command: [process.execPath, join(studio.submodule ? join(project, studio.path) : project, 'bin', 'studio.mjs'), 'bake'], soft: true },
  ];
  return { ref, sha, top, folder, project, steps };
}

export const planLines = (plan) => [
  `--at ${plan.ref}: ${plan.sha.slice(0, 7)} in ${plan.folder}, removed after`,
  ...plan.steps.map((step) => `  ${step.what}: ${step.copy ? `copy ${step.copy[0]} -> ${step.copy[1]}; ` : ''}(cd ${step.cwd}) ${step.command.join(' ')}`),
  `  then: git worktree remove --force ${plan.folder}`,
];

export async function atRef(ref, run, log = console.log) {
  const plan = refPlan(ref);
  if (existsSync(plan.folder)) git(plan.top, 'worktree', 'remove', '--force', plan.folder);
  try {
    for (const step of plan.steps) {
      if (step.copy && existsSync(step.copy[0])) cpSync(step.copy[0], step.copy[1], { recursive: true });
      const done = spawnSync(step.command[0], step.command.slice(1), { cwd: step.cwd, encoding: 'utf8', env: { ...process.env, STUDIO_PROJECT: plan.project } });
      if (done.status === 0) continue;
      const said = `${step.what} failed: ${(done.stderr || done.stdout || done.error?.message || '').trim().split('\n').slice(-3).join(' | ')}`;
      if (!step.soft) throw new Error(said);
      log(`--at ${ref}: ${said}; going on`);
    }
    return await run(plan.project, plan);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', plan.folder], { cwd: plan.top });
  }
}
