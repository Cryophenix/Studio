import MAKERS from 'virtual:studio-modules/{makers}/*.js';

const BANNER_EXPORTS = ['designs', 'isBanner', 'bannerBox', 'defaultPiece'];

export async function projectBanners(catalogue) {
  const wanted = new Set([...catalogue.assets.values()].filter((asset) => asset.note.status === 'made').map((asset) => asset.note.maker));
  const found = [];
  for (const [file, load] of Object.entries(MAKERS)) {
    if (!wanted.has(file.split('/').pop().replace(/\.js$/, ''))) continue;
    try {
      const maker = await load();
      if (BANNER_EXPORTS.every((name) => maker[name])) found.push({ file, ...Object.fromEntries(BANNER_EXPORTS.map((name) => [name, maker[name]])) });
    } catch (error) {
      console.warn(`the maker ${file} does not load in the page: its banners show no design swatches`, error);
    }
  }
  return found;
}
