import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { studioOf } from './checkouts.mjs';

const MERGE_AGENT = {
  name: 'merge-agent',
  usage: `usage: studio merge-agent <branch> [flags]
  merges an agent's branch without committing, brings studio/ to the Studio version the merge names when the Studio is a submodule,
  then verifies it; stops on a conflict with the files listed.
  When clean, the merge stays staged: git commit to keep it, git merge --abort to drop it.`,
  flags: [
    flag('--no-verify', 'merges and stages only; run studio verify once after a batch of merges'),
    flag('--squash', 'stages the branch as one change instead of a merge: git commit with a message naming the work, git reset --merge to drop it'),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('give one branch');
    return options;
  },
};

const { args: [branch], noVerify, squash } = readCommand(MERGE_AGENT);
const drop = squash ? 'git reset --merge' : 'git merge --abort';
const ROOT = PROJECT.root;

const git = (...parts) => spawnSync('git', parts, { cwd: ROOT, encoding: 'utf8' });

const dirty = git('status', '--porcelain', '--untracked-files=no', '--ignore-submodules=dirty').stdout.trim();
if (dirty) {
  console.error(`merge-agent: the tree has uncommitted changes, merged nothing:\n${dirty}`);
  process.exit(1);
}

const merge = squash ? git('merge', '--squash', branch) : git('merge', '--no-ff', '--no-commit', branch);
const conflicts = git('diff', '--name-only', '--diff-filter=U').stdout.trim();
if (conflicts) {
  console.log(`CONFLICT merging ${branch}:\n${conflicts}\nresolve, then git commit; or ${drop}`);
  process.exit(1);
}
if (merge.status !== 0) {
  console.error(`merge-agent: ${merge.stderr.trim() || merge.stdout.trim()}`);
  process.exit(1);
}

const studio = studioOf(ROOT);
if (studio.submodule) {
  const filled = git('submodule', 'update', '--init', studio.path);
  if (filled.status !== 0) {
    console.error(`merge-agent: studio/ does not follow the merge: ${filled.stderr.trim()}`);
    process.exit(1);
  }
}

const stat = git('diff', '--cached', '--stat').stdout.trim().split('\n');
console.log(`merged ${branch}, staged: ${stat.at(-1)?.trim() || 'nothing'}`);
if (noVerify) {
  console.log('not verified: git commit to keep it, and run studio verify after the batch');
  process.exit(0);
}
const verify = spawnSync(process.execPath, [join(studio.folder, 'tools', 'verify.mjs')], { cwd: ROOT, env: { ...process.env, STUDIO_PROJECT: ROOT }, stdio: 'inherit' });
const redrawn = git('status', '--porcelain', '--untracked-files=no', '--ignore-submodules=dirty').stdout.split('\n').filter((line) => line[1] && line[1] !== ' ').map((line) => line.slice(3));
if (redrawn.length) console.log(`verify changed files not in the merge (git add them before committing): ${redrawn.join(', ')}`);
console.log(verify.status === 0 ? `merge-agent: verify ok, git commit to keep ${branch}` : `merge-agent: verify FAILED, fix on ${branch}, ${drop}, then merge again`);
process.exit(verify.status === 0 ? 0 : 1);
