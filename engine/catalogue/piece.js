export const PIECE = '~';

export const assetIdOf = (id) => String(id).split(PIECE)[0];
export const isPiece = (id) => String(id).includes(PIECE);
