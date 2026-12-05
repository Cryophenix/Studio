import * as source from 'virtual:studio-props';

const MOST_SEED = 1000000;
let listed = null;

export function codeKinds() {
  listed ??= new Map(source.kinds().map((kind) => [kind.id, kind]));
  return listed;
}

export const codeKindOf = (id) => codeKinds().get(id) ?? null;

function built(object, kind) {
  object.userData.fromSource = true;
  object.userData.codeKind = kind.kind;
  return object;
}

export function buildCode(id, { seed, params } = {}) {
  const kind = codeKindOf(id);
  if (!kind) throw new Error(`the prop source has no kind with the id ${id}`);
  return built(source.build(kind.kind, { ...(seed !== undefined && { seed }), ...(params && { params }) }), kind);
}

export const sourceFileOf = async (id) => (source.sourceFile && codeKindOf(id) ? source.sourceFile(codeKindOf(id).kind) : null);

export async function codeProposals() {
  if (!source.proposals) return [];
  const byKind = new Map([...codeKinds().values()].map((kind) => [kind.kind, kind]));
  return (await source.proposals()).map(({ kind, file, error, build }) => {
    const found = byKind.get(kind) ?? null;
    return {
      id: found?.id ?? null, file, error: error ?? (found ? null : `no kind ${kind ?? ''} beside it in the prop source`),
      build: found && build ? ({ seed } = {}) => built(build({ ...(seed !== undefined && { seed }) }), found) : null,
    };
  });
}

export const rolledSeed = () => 1 + Math.floor(Math.random() * MOST_SEED);
