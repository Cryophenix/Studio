import { bannerMaker } from '../../pipeline/bake/made/banners.js';

const FLAGS = bannerMaker({
  assets: {
    FLAG_SWALLOWTAIL: { designs: ['flag_swallowtail', 'hanging_brackets', 'hanging_two_faced'], box: [1.31, 0.69, 3] },
  },
});

export const { designs, bannerFace, isBanner, bannerBox, defaultPiece, pieceLevels } = FLAGS;
