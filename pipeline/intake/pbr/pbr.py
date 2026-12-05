import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

LUMA = np.array([0.2126, 0.7152, 0.0722])
ALBEDO = (0.015, 0.87)
SITES = {
    'polyhaven': {'colour': '_diff', 'normal': '_nor_gl', 'arm': '_arm'},
    'ambientcg': {'colour': '_Color', 'normal': '_NormalGL', 'rough': '_Roughness', 'occlusion': '_AmbientOcclusion'},
}
PICTURES = ('.png', '.jpg', '.jpeg', '.webp')


def to_linear(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def resized(path, size, flip=False):
    im = Image.open(path).convert('RGB')
    if size and im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    return im.transpose(Image.FLIP_TOP_BOTTOM) if flip else im


def load_linear(path, size):
    return to_linear(np.asarray(resized(path, size), dtype=np.float64) / 255)


def mean_of(path):
    return load_linear(path, 256).reshape(-1, 3).mean(0)


def tint(src, target_mean, contrast, saturation):
    lum = src @ LUMA
    mean_lum = lum.mean()
    shade = 1 + contrast * (lum / mean_lum - 1)
    chroma = (src / src.reshape(-1, 3).mean(0)) / np.maximum(lum / mean_lum, 1e-4)[..., None]
    chroma = chroma ** saturation
    out = np.asarray(target_mean)[None, None, :] * shade[..., None] * chroma
    return out * (np.asarray(target_mean) / out.reshape(-1, 3).mean(0))


def save_srgb(lin, path):
    Image.fromarray((to_srgb(lin) * 255 + 0.5).astype(np.uint8)).save(path)


def unit_png(n):
    n = n / np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8))


def levelled_normal(im, flip, level, relief):
    n = np.asarray(im, dtype=np.float64) / 255 * 2 - 1
    for axis in level:
        n[..., axis] -= np.median(n[..., axis])
    n[..., :2] *= relief
    if flip:
        n[..., 1] = -n[..., 1]
    return unit_png(n)


def wrap_blur(a, radius):
    return gaussian_filter(a, radius, mode='wrap')


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    drow = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    return unit_png(np.stack([-dx * strength, drow * strength, np.ones_like(h)], axis=2))


def dips(profile, depth):
    return np.where(profile < np.median(profile) - depth)[0]


def coursed(lum):
    mask = np.zeros_like(lum)
    rows = dips(lum.mean(1), 6 / 255)
    mask[rows, :] = 1
    edges = [0, *[r for r in rows if r - 1 not in rows], lum.shape[0]]
    for top, bottom in zip(edges[:-1], edges[1:]):
        band = lum[top + 5:bottom - 5]
        if len(band):
            mask[top:bottom, dips(band.mean(0), 15 / 255)] = 1
    return mask


def orm_png(occlusion, rough):
    orm = np.stack([occlusion, rough, np.zeros_like(rough)], axis=2)
    return Image.fromarray((np.clip(orm, 0, 1) * 255 + 0.5).astype(np.uint8))


def describe(materials, name, changes, drop=()):
    path = materials / f'{name}.json'
    note = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'status': 'texture'}
    note.update(changes)
    for key in drop:
        note.pop(key, None)
    path.write_text(json.dumps(note, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    return str(path)


HOW = {
    'courses': 'height from the colour picture: the joints, found as the dark rows and the dark columns of each course, low; darker veins faintly low; joints rougher and occluded',
    'darker': 'height from the colour picture: darker joints low, so each stone is cushioned; joints rougher and occluded',
    'flat': 'roughness from the colour picture: darker veins a little rougher; no normal map',
}


def derive(job):
    materials = Path(job['materials'])
    name, joints = job['name'], job['joints']
    colour = materials / f'{name}.png'
    size = job.get('size') or Image.open(colour).size[0]
    rgb = np.asarray(resized(colour, size), dtype=np.float64) / 255
    lum = rgb @ LUMA
    if joints == 'courses':
        mask = coursed(lum)
    elif joints == 'darker':
        mask = np.clip((np.median(lum) - wrap_blur(lum, 1.0)) / 0.12, 0, 1)
    else:
        mask = np.zeros_like(lum)
    joint = wrap_blur(mask, 2.0 if joints == 'darker' else 1.2)
    vein = np.clip((np.median(lum) - lum) / 0.25, 0, 1) * (1 - mask) * (joints != 'darker')
    height = 1 - joint - 0.06 * wrap_blur(vein, 1.5)
    rough = job['rough'] + 0.35 * joint + 0.12 * vein
    occlusion = 1 - 0.45 * wrap_blur(joint, 2.0)
    orm_png(occlusion, rough).save(materials / f'{name}_orm.png')
    normal = materials / f'{name}_normal.png'
    if joints == 'flat':
        normal.unlink(missing_ok=True)
        changes, drop = {'orm': f'{name}_orm.png'}, ('normal',)
    else:
        normal_from_height(height, job['strength']).save(normal)
        changes, drop = {'normal': normal.name, 'orm': f'{name}_orm.png'}, ()
    changes['source'] = {'derived': colour.name, 'joints': joints, 'how': HOW[joints]}
    if job.get('tile'):
        changes['tile'] = job['tile']
    return {'wrote': [str(materials / f'{name}_orm.png'), *([] if joints == 'flat' else [str(normal)]), describe(materials, name, changes, drop)]}


def find(folder, part):
    for path in sorted(folder.iterdir()):
        if part in path.name and path.suffix.lower() in PICTURES:
            return path
    return None


def site_of(folder):
    for site, maps in SITES.items():
        if find(folder, maps['colour']):
            return site
    raise SystemExit(f'pbr: {folder} holds no Poly Haven (*_diff) or ambientCG (*_Color) colour picture')


def arm_of(folder, site, size, flip):
    maps = SITES[site]
    if site == 'polyhaven':
        arm = np.asarray(resized(find(folder, maps['arm']), size, flip), dtype=np.float64) / 255
        return arm[..., 0], arm[..., 1]
    rough = np.asarray(resized(find(folder, maps['rough']), size, flip), dtype=np.float64)[..., 0] / 255
    occlusion_file = find(folder, maps['occlusion'])
    occlusion = np.asarray(resized(occlusion_file, size, flip), dtype=np.float64)[..., 0] / 255 if occlusion_file else np.ones_like(rough)
    return occlusion, rough


def from_set(job):
    materials, folder = Path(job['materials']), Path(job['folder'])
    name, size, flip = job['name'], job['size'], job['flip']
    site = site_of(folder)
    maps = SITES[site]
    for kind, part in maps.items():
        if kind != 'occlusion' and not find(folder, part):
            raise SystemExit(f'pbr: {folder} has no *{part} picture for the {site} set')
    colour_path = materials / f'{name}.png'
    source = to_linear(np.asarray(resized(find(folder, maps['colour']), size, flip), dtype=np.float64) / 255)
    origin = {site: folder.name, 'license': 'CC0', 'files': f'source/{name}/'}
    if colour_path.exists():
        target = mean_of(colour_path)
        source = tint(source, target, job['contrast'], job['saturation'])
        origin['tint'] = {'mean': [round(float(x), 4) for x in target], 'contrast': job['contrast'], 'saturation': job['saturation']}
    materials.mkdir(parents=True, exist_ok=True)
    save_srgb(source, colour_path)
    levelled_normal(resized(find(folder, maps['normal']), size, flip), flip, job['level'], job['relief']).save(materials / f'{name}_normal.png')
    orm_png(*arm_of(folder, site, size, flip)).save(materials / f'{name}_orm.png')
    kept = materials / 'source' / name
    kept.mkdir(parents=True, exist_ok=True)
    for path in folder.iterdir():
        if any(part in path.name for part in maps.values()):
            shutil.copy(path, kept / path.name)
    if job['level']:
        origin['levelled'] = 'normal map: median tilt removed along ' + ' and '.join('xy'[a] for a in job['level'])
    if job['relief'] != 1:
        origin['relief'] = job['relief']
    if flip:
        origin['flipped'] = True
    changes = {'normal': f'{name}_normal.png', 'orm': f'{name}_orm.png', 'source': origin}
    if job.get('tile'):
        changes['tile'] = job['tile']
    return {'site': site, 'wrote': [str(colour_path), str(materials / f'{name}_normal.png'), str(materials / f'{name}_orm.png'), str(kept), describe(materials, name, changes)]}


def retint(job):
    materials = Path(job['materials'])
    name = job['name']
    colour_path = materials / f'{name}.png'
    origin = Path(job['from']) if job.get('from') else colour_path
    target = np.asarray(job['mean']) if job.get('mean') else mean_of(Path(job['like']))
    size = Image.open(origin).size[0]
    save_srgb(tint(load_linear(origin, size), target, job['contrast'], job['saturation']), colour_path)
    note_path = materials / f'{name}.json'
    note = json.loads(note_path.read_text(encoding='utf-8')) if note_path.exists() else {}
    source = {**note.get('source', {}), 'tint': {'mean': [round(float(x), 4) for x in target], 'contrast': job['contrast'], 'saturation': job['saturation']}}
    return {'wrote': [str(colour_path), describe(materials, name, {'source': source})]}


def albedo_out(path):
    lum = load_linear(path, 512) @ LUMA
    return float(((lum < ALBEDO[0]) | (lum > ALBEDO[1])).mean())


def audit(job):
    materials = Path(job['materials'])
    most = job['most']
    problems, rows, named = [], [], set()
    notes = sorted(materials.glob('*.json'))
    for note_path in notes:
        name = note_path.stem
        note = json.loads(note_path.read_text(encoding='utf-8'))
        named.add(note_path.name)
        maps = {'colour': f'{name}.png', 'normal': note.get('normal'), 'orm': note.get('orm'), 'relief': note.get('relief')}
        row = {'name': name, 'tile': note.get('tile'), 'sizes': {}}
        for kind, file in maps.items():
            if not file:
                continue
            named.add(file)
            path = materials / file
            if not path.exists():
                problems.append(f'{name}: {kind} {file} is missing')
                continue
            width, height = Image.open(path).size
            row['sizes'][kind] = [width, height]
            if width != height:
                problems.append(f'{name}: {file} is {width}x{height}, not square')
            if width & (width - 1) or height & (height - 1):
                problems.append(f'{name}: {file} is {width}x{height}, not a power of two')
            if max(width, height) > most:
                problems.append(f'{name}: {file} is {width}x{height}, over {most}')
        shading = {kind: size for kind, size in row['sizes'].items() if kind != 'relief'}
        if len({tuple(size) for size in shading.values()}) > 1:
            problems.append(f"{name}: its maps differ in size ({', '.join(f'{k} {w}x{h}' for k, (w, h) in shading.items())})")
        for kind, suffix in (('normal', '_normal.png'), ('orm', '_orm.png')):
            if not maps[kind] and (materials / f'{name}{suffix}').exists():
                problems.append(f'{name}: {name}{suffix} is on disk but its json names no {kind}')
                named.add(f'{name}{suffix}')
        if 'colour' in row['sizes']:
            row['albedo_out'] = albedo_out(materials / maps['colour'])
        rows.append(row)
    unused = sorted(path.name for path in materials.iterdir() if path.is_file() and path.name not in named)
    for file in unused:
        problems.append(f'{file}: named by no material json')
    return {'materials': rows, 'unused': unused, 'problems': problems}


JOBS = {'derive': derive, 'set': from_set, 'tint': retint, 'audit': audit}

if __name__ == '__main__':
    job = json.loads(sys.argv[1])
    print(json.dumps(JOBS[job['job']](job)))
