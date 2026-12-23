import { ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, LoadingManager, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import transcoderScript from 'three/examples/jsm/libs/basis/basis_transcoder.js?url';
import { drawn } from '../render/switches.js';
import { bakedUrl, designFile } from '../catalogue/listing.js';
import { pictureMean } from './pictureMean.js';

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
const compressed = !drawn('compressed-textures') ? Promise.resolve({}) : fetch(bakedUrl('textures.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

export function compressTexturesFor(renderer) {
  if (!drawn('compressed-textures') || compressedLoader) return;
  compressedLoader = ktx2For(renderer);
}

export const ktx2For = (renderer) => (reader ??= new KTX2Loader().setTranscoderPath(TRANSCODER).detectSupport(renderer));

const imageName = (url) => decodeURIComponent(new URL(url, HERE).pathname.split('/').pop());

async function compressedTexture(entry, name) {
  if (!entry) return null;
  try {
    return await compressedLoader.loadAsync(bakedUrl(entry.file));
  } catch (error) {
    console.warn(`${entry.file} did not load; ${name} is used as it is`, error);
    return null;
  }
}

const REPEATED = { flipY: false, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true };

function pixelsOf(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, image.width, image.height).data;
}

async function loadedPicture(name, colorSpace) {
  const entry = compressedLoader && (await compressed).materials?.[name];
  const texture = await compressedTexture(entry, name);
  if (texture) return { texture: Object.assign(texture, REPEATED, { colorSpace }), size: entry.size, mean: entry.mean };
  const response = await fetch(designFile(`materials/${name}`));
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  return { texture: Object.assign(new Texture(image), REPEATED, { colorSpace }), size: [image.width, image.height], get mean() { return pictureMean(pixelsOf(image), colorSpace === SRGBColorSpace); } };
}

const materialPictures = new Map();
export function materialPicture(name, colorSpace) {
  const key = `${name}|${colorSpace}`;
  if (!materialPictures.has(key)) materialPictures.set(key, loadedPicture(name, colorSpace));
  return materialPictures.get(key);
}

async function decodedImage(url) {
  const name = imageName(url), ready = await compressedTexture(compressedLoader && (await compressed).images?.[name], name);
  if (ready) return ready;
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
