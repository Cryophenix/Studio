import { ImageBitmapLoader, LoadingManager, Texture } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import transcoderScript from 'three/examples/jsm/libs/basis/basis_transcoder.js?url';
import { drawn } from '../render/switches.js';
import { bakedUrl } from '../catalogue/listing.js';

const MODEL_TEXTURE_MOST = 1024;
export const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'];
const SHARED_IMAGE = /^image\.[0-9a-f]+\.(jpg|png|webp)$/;

export function shrink(texture) {
  const image = texture.image, longest = Math.max(image?.width || 0, image?.height || 0);
  if (longest <= MODEL_TEXTURE_MOST) return;
  const k = MODEL_TEXTURE_MOST / longest, canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * k));
  canvas.height = Math.max(1, Math.round(image.height * k));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();
  texture.image = canvas;
  texture.needsUpdate = true;
}

const decodedImages = new Map(), imageLoader = new ImageBitmapLoader();
const HERE = import.meta.url;
const TRANSCODER = new URL('./', new URL(transcoderScript, location.href)).href;
let compressedLoader = null, reader = null;
const compressedImages = !drawn('compressed-textures') ? Promise.resolve({}) : fetch(bakedUrl('textures.json')).then((r) => (r.ok ? r.json() : {})).then((listing) => listing.images ?? {}).catch(() => ({}));

export function compressTexturesFor(renderer) {
  if (!drawn('compressed-textures') || compressedLoader) return;
  compressedLoader = ktx2For(renderer);
}

export const ktx2For = (renderer) => (reader ??= new KTX2Loader().setTranscoderPath(TRANSCODER).detectSupport(renderer));

const imageName = (url) => decodeURIComponent(new URL(url, HERE).pathname.split('/').pop());

async function decodedImage(url) {
  const compressed = compressedLoader && (await compressedImages)[imageName(url)];
  if (compressed) {
    try {
      return await compressedLoader.loadAsync(bakedUrl(compressed.file));
    } catch (error) {
      console.warn(`${compressed.file} did not load; ${imageName(url)} is used as it is`, error);
    }
  }
  const texture = new Texture(await imageLoader.loadAsync(url));
  shrink(texture);
  texture.needsUpdate = true;
  return texture;
}

const sharedImages = {
  load(url, onLoad, onProgress, onError) {
    if (!decodedImages.has(url)) decodedImages.set(url, decodedImage(url));
    decodedImages.get(url).then((decoded) => onLoad(decoded.clone()), onError);
  },
};

export const sharingImages = new LoadingManager();
sharingImages.addHandler(SHARED_IMAGE, sharedImages);
