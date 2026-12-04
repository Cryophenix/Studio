import { readCommand } from './cli.mjs';

const PROBES = {
  floating: { module: '../probe/floating.mjs', help: 'parts of a model that touch neither the ground nor a part that does' },
};

function listing() {
  const width = Math.max(...Object.keys(PROBES).map((name) => name.length));
  return ['usage: node studio/bin/studio.mjs probe <probe> [arguments]; <probe> --help prints its flags', ...Object.entries(PROBES).map(([name, { help }]) => `  ${name.padEnd(width)}  ${help}`)].join('\n');
}

const [name, ...rest] = process.argv.slice(2);
if (!name || name === '--help' || name === '-h') {
  console.log(listing());
} else if (!PROBES[name]) {
  console.error(`probe: no probe ${name}\n${listing()}`);
  process.exitCode = 1;
} else {
  const probe = await import(PROBES[name].module);
  try {
    process.exitCode = await probe.run(readCommand(probe.command, rest));
  } catch (error) {
    console.error(`probe ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
