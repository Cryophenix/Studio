const HELP = { name: '--help', help: 'prints this' };

const camel = (name) => name.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());

export function flag(spelling, help, more = {}) {
  const [name, shape] = spelling.split(/ (.*)/s);
  return { name, shape, help, key: camel(name.slice(2)), ...more };
}

export function need(value, good, words) {
  if (!good(value)) throw new Error(words);
  return value;
}

export const numberAs = (words, good = Number.isFinite) => (text) => need(Number(text), good, words);
export const oneOf = (...choices) => (text) => need(text, (value) => choices.includes(value), `takes ${choices.join(' or ')}`);
export const millisecondsOf = (text) => numberAs('takes seconds', (n) => n > 0)(text) * 1000;
export const listOf = (text) => text.split(',').map((word) => word.trim()).filter(Boolean);

export function usageOf({ usage, flags = [], notes }) {
  const rows = [...flags, HELP];
  const left = rows.map((row) => (row.shape ? `${row.name} ${row.shape}` : row.name));
  const width = Math.max(...left.map((text) => text.length));
  const lines = rows.map((row, k) => `  ${left[k].padEnd(width)}  ${row.help}${row.default === undefined ? '' : ` (default ${row.default})`}`);
  return [usage, ...lines, ...(notes ? [notes] : [])].join('\n');
}

function parse({ flags = [] }, argv) {
  const named = new Map(flags.map((row) => [row.name, row]));
  const options = { args: [] };
  for (const row of flags) if (row.default !== undefined) options[row.key] = row.as ? row.as(row.default) : row.default;
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === '--') continue;
    if (word === HELP.name || word === '-h') return null;
    if (!word.startsWith('--')) {
      options.args.push(word);
      continue;
    }
    const row = named.get(word);
    if (!row) throw new Error(`unknown flag ${word}`);
    if (row.greedy) {
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) options[row.key] = [...(options[row.key] ?? []), argv[++i]];
      continue;
    }
    if (!row.shape) {
      options[row.key] = 'set' in row ? row.set : true;
      continue;
    }
    const text = argv[++i];
    if (text === undefined) throw new Error(`${word} needs a value`);
    try {
      const value = row.as ? row.as(text) : text;
      if (row.take) row.take(options, value);
      else if (row.many) options[row.key] = [...(options[row.key] ?? []), value];
      else options[row.key] = value;
    } catch (error) {
      throw new Error(`${word} ${error.message}`);
    }
  }
  return options;
}

export function parseCommand(command, argv) {
  const options = parse(command, argv);
  if (!options) throw new Error('--help is not a command to run');
  return command.check ? command.check(options) : options;
}

export function readCommand(command, argv = process.argv.slice(2)) {
  try {
    const options = parse(command, argv);
    if (!options) {
      console.log(usageOf(command));
      process.exit(0);
    }
    return command.check ? command.check(options) : options;
  } catch (error) {
    console.error(`${command.name}: ${error.message}\n${usageOf(command)}`);
    process.exit(command.failCode ?? 1);
  }
}
