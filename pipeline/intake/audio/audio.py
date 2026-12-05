import json
import sys
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import signal

from dsp import (SR, attack_decay, bandpass, brown, crackles, decode, echo, highpass, limit, loudness_db, lowpass, normalise, panned, phase_of, pink, reverb,
                 saw, seconds, stereo, stretched, swept, swept_each, timeline, trim_head, trim_tail, white, widen, write_wav)

HORN_ATTACK = 0.12
HORN_SCOOP = 0.08
HORN_VIBRATO = 4.1
ECHO_LOWPASS = 3500
HOP = 0.05
CROSSFADE = 0.08
TREMOLO_SQUARE_EDGE = 6
CHIME = ((1.0, 1.0), (2.0, 0.28), (2.76, 0.22), (5.4, 0.08))
WAVES = {'sine': np.sin, 'saw': saw, 'square': lambda phase: np.sign(np.sin(phase))}
NOISES = {'white': white, 'pink': pink, 'brown': brown}


def seed_of(name, variant):
    return sum((i + 1) * ord(c) for i, c in enumerate(name)) * 97 + variant


def filtered(x, spec):
    if spec.get('highpass') and spec.get('lowpass'):
        return bandpass(x, spec['highpass'], spec['lowpass'])
    if spec.get('highpass'):
        return highpass(x, spec['highpass'])
    if spec.get('lowpass'):
        return lowpass(x, spec['lowpass'])
    return x


def file_of(spec, variant):
    files = spec['file'] if isinstance(spec['file'], list) else [spec['file']]
    return files[(variant - 1) % len(files)]


def sample_layer(spec, sources, variant):
    x = decode(sources / file_of(spec, variant))
    start = seconds(spec.get('start', 0))
    x = x[:, start: start + seconds(spec['length']) if 'length' in spec else None].copy()
    if spec.get('reverse'):
        x = x[:, ::-1].copy()
    if spec.get('rate', 1) != 1:
        ratio = Fraction(1 / spec['rate']).limit_denominator(64)
        x = signal.resample_poly(x, ratio.numerator, ratio.denominator, axis=1)
    if spec.get('stretch', 1) != 1:
        x = stretched(x, spec['stretch'])
    x = sweep_of(spec, filtered(x, spec), x.shape[1])
    ramp = min(seconds(spec.get('attack', 0.002)), x.shape[1])
    x[:, :ramp] *= np.linspace(0, 1, ramp)
    return panned(x, spec['pan']) if 'pan' in spec else x


def wave_of(spec):
    name = spec.get('wave', 'sine')
    if name == 'pulse':
        duty = spec.get('duty', 0.5)
        return lambda phase: np.where((phase / (2 * np.pi)) % 1.0 < duty, 1.0, -1.0)
    if name not in WAVES:
        raise SystemExit(f"audio: a wave is sine, saw, square or pulse, not {name}")
    return WAVES[name]


def glided(spec, t, shift):
    start = spec['from'] * shift
    end = spec.get('to', spec['from']) * shift
    return end + (start - end) * np.exp(-t / spec.get('glide', 0.05))


def horn(rng, spec, t, shift, env):
    attack = spec.get('attack', HORN_ATTACK)
    base = glided(spec, t, shift) * 2 ** (-HORN_SCOOP * np.exp(-t / 0.35))
    vibrato = spec.get('vibrato', 0.003) * np.clip((t - attack) / 1.0, 0, 1) * np.sin(2 * np.pi * HORN_VIBRATO * t)
    wave = wave_of({'wave': 'saw', **spec})
    voices = []
    for detune in (0.0, spec.get('detune', 0.09)):
        drift = lowpass(white(rng, len(t)), 1.5) * 0.06
        voices.append(wave(phase_of(base * 2 ** (detune / 12) * (1 + vibrato + drift))))
    raw = voices[0] * 0.55 + voices[1] * 0.45
    growl = 1 + 0.18 * env * np.sin(phase_of(base * 0.5))
    brass = swept(raw * growl, spec.get('cutoff', 180) + spec.get('bright', 1200) * env ** 1.5, 1.2) * env
    return brass + bandpass(brass, 350, 1100) * 0.8


def sweep_of(spec, x, n):
    sweep = spec.get('sweep')
    if not sweep:
        return x
    points = sweep['points']
    if not points or any(len(point) != 2 or point[1] <= 0 for point in points) or any(b[0] < a[0] for a, b in zip(points, points[1:])):
        raise SystemExit("audio: a sweep's points are [seconds, Hz] pairs in time order, every Hz above 0")
    cutoffs = np.exp(np.interp(np.arange(n) / SR, [t for t, _ in points], [np.log(hz) for _, hz in points]))
    if sweep.get('filter', 'lowpass') not in ('lowpass', 'bandpass'):
        raise SystemExit(f"audio: a sweep's filter is lowpass or bandpass, not {sweep['filter']}")
    return swept_each(x, cutoffs, sweep.get('q', 0.8), sweep.get('filter') == 'bandpass')


def made_layer(rng, spec, vary):
    kind = spec['kind']
    attack, decay = spec.get('attack', HORN_ATTACK if kind == 'horn' else 0.002), spec.get('decay', 0.2)
    t = timeline(spec.get('length', attack + decay * 6))
    n = len(t)
    shift = rng.uniform(1 - vary, 1 + vary)
    env = attack_decay(t, attack, decay)
    if kind == 'tone':
        mono = filtered(wave_of(spec)(phase_of(glided(spec, t, shift))) * env, spec)
    elif kind == 'horn':
        mono = filtered(horn(rng, spec, t, shift, env), spec)
    elif kind == 'noise':
        mono = filtered(NOISES[spec.get('colour', 'white')](rng, n) * env, spec)
    elif kind == 'chime':
        mono = np.zeros(n)
        for k, note in enumerate(spec['notes']):
            tt = np.maximum(t - k * spec.get('gap', 0.1), 0)
            mono += sum(np.sin(2 * np.pi * note * shift * ratio * tt) * gain * np.exp(-tt / (decay / ratio ** 0.5)) for ratio, gain in CHIME) * np.minimum(tt / 0.002, 1.0) * (tt > 0)
        mono = filtered(mono, spec)
    elif kind == 'crackle':
        mono = crackles(rng, n, spec.get('density', 1000), decay, spec.get('highpass', 1800), spec.get('lowpass', 9000))
    else:
        raise SystemExit(f"audio: a layer's kind is tone, horn, noise, chime, crackle or sample, not {kind}")
    return stereo(sweep_of(spec, mono, n), spec.get('pan', 0))


def faded(x, spec):
    fade = spec.get('fade')
    if fade is None:
        return x
    if not (isinstance(fade, list) and len(fade) == 2 and all(isinstance(share, (int, float)) and share >= 0 for share in fade) and sum(fade) <= 1):
        raise SystemExit("audio: a fade is [in, out], each a share of the layer from 0 to 1, the two adding up to at most 1")
    n = x.shape[1]
    rise, fall = int(round(fade[0] * n)), int(round(fade[1] * n))
    x = x.copy()
    if rise:
        x[:, :rise] *= np.linspace(0, 1, rise)
    if fall:
        x[:, n - fall:] *= np.linspace(1, 0, fall)
    return x


def tremolo_wave(shape, phase):
    if shape == 'sine':
        return np.sin(phase)
    if shape == 'triangle':
        return 2 / np.pi * np.arcsin(np.sin(phase))
    if shape == 'square':
        return np.tanh(TREMOLO_SQUARE_EDGE * np.sin(phase)) / np.tanh(TREMOLO_SQUARE_EDGE)
    raise SystemExit(f"audio: a tremolo's shape is sine, triangle or square, not {shape}")


def trembled(x, spec):
    tremolo = spec.get('tremolo')
    if not tremolo:
        return x
    rate, depth = tremolo.get('rate', 0), tremolo.get('depth', 0.5)
    if not (rate > 0 and 0 <= depth <= 1):
        raise SystemExit("audio: a tremolo is { rate: Hz above 0, depth: 0 to 1, shape?: sine|triangle|square }")
    wave = tremolo_wave(tremolo.get('shape', 'sine'), 2 * np.pi * rate * np.arange(x.shape[1]) / SR + np.pi / 2)
    return x * (1 - depth * (1 - wave) / 2)


def mix(parts):
    n = max(seconds(at) + x.shape[1] for at, x in parts)
    out = np.zeros((2, n))
    for at, x in parts:
        start = seconds(at)
        out[:, start: start + x.shape[1]] += x
    return out


def synth(job):
    recipe, sources, made = job['recipe'], Path(job['sources']), []
    for variant in range(1, recipe.get('variants', 1) + 1):
        rng = np.random.default_rng(seed_of(job['id'], variant + recipe.get('seed', 0)))
        parts = []
        for spec in recipe['layers']:
            x = sample_layer(spec, sources, variant) if spec['kind'] == 'sample' else made_layer(rng, spec, recipe.get('vary', 0))
            parts.append((spec.get('at', 0), faded(trembled(x, spec), spec) * spec.get('gain', 1)))
        x = mix(parts)
        if recipe.get('width'):
            x = widen(x, recipe['width'])
        if recipe.get('echo'):
            x = echo(x, recipe['echo']['taps'], recipe['echo'].get('lowpass', ECHO_LOWPASS))
        if recipe.get('reverb'):
            room = recipe['reverb']
            x = reverb(rng, x, room.get('wet', 0.2), room.get('length', 1.5), room.get('decay', 0.4), room.get('damp', 5000))
        x = normalise(trim_tail(x))
        out = Path(job['out']) / f"{job['id']}-{variant}.wav"
        write_wav(out, x)
        made.append({'wav': str(out), 'seconds': round(x.shape[1] / SR, 3)})
    return made


def process(job):
    x = trim_head(decode(job['file']))
    x = x * 10 ** ((job['loudness'] - loudness_db(x)) / 20)
    if job.get('highpass'):
        x = highpass(x, job['highpass'])
    if job.get('widen'):
        x = widen(x, job['widen'])
    if job.get('echo'):
        x = echo(x, job['echo'], job.get('echoLowpass') or ECHO_LOWPASS)
    if job.get('reverb'):
        x = reverb(np.random.default_rng(7), x, job['reverb'], 1.4, 0.3, 4500)
    if job.get('lowpass'):
        x = lowpass(x, job['lowpass'])
    x = limit(trim_tail(x, 10 ** (-60 / 20)))
    write_wav(job['out'], x)
    return {'seconds': round(x.shape[1] / SR, 3)}


def band_features(mono):
    hop = int(HOP * SR)
    freqs, _, spec = signal.stft(mono, SR, nperseg=4096, noverlap=4096 - hop, boundary=None)
    edges = np.geomspace(60, 12000, 33)
    bands = np.stack([np.abs(spec[(freqs >= lo) & (freqs < hi)]).sum(axis=0) for lo, hi in zip(edges[:-1], edges[1:])])
    logs = np.log1p(bands * 50)
    return logs / (np.linalg.norm(logs, axis=0, keepdims=True) + 1e-9)


def find_loop(x, start_range, end_range, context):
    feats = band_features(x.mean(axis=0))
    width = int(context / HOP)
    energy = np.convolve(np.sum(feats ** 2, axis=0), np.ones(width), mode='valid')
    first = max(width, int(start_range[0] / HOP))
    last = int(start_range[1] / HOP)
    best = (np.inf, None, None)
    for e in range(int(end_range[0] / HOP), int(end_range[1] / HOP)):
        tail = feats[:, e - width: e]
        cross = sum(signal.correlate(feats[b], tail[b], mode='valid', method='fft') for b in range(feats.shape[0]))
        ends_at = np.arange(first, min(last, len(cross) + width))
        cost = (np.sum(tail ** 2) + energy[ends_at - width] - 2 * cross[ends_at - width]) / width
        i = int(np.argmin(cost))
        if cost[i] < best[0]:
            best = (cost[i], ends_at[i] * HOP, e * HOP)
    return best


def refine(x, start, end, search=0.03):
    mono = x.mean(axis=0)
    span = int(0.12 * SR)
    reach = int(search * SR)
    e = int(end * SR)
    s0 = int(start * SR)
    ref = mono[e - span: e]
    best = (-np.inf, s0)
    for s in range(max(span, s0 - reach), s0 + reach):
        candidate = mono[s - span: s]
        score = np.dot(ref, candidate) / (np.linalg.norm(ref) * np.linalg.norm(candidate) + 1e-9)
        if score > best[0]:
            best = (score, s)
    return best[1], e, best[0]


def loop(job):
    x = decode(job['file'])
    duration = x.shape[1] / SR
    end_range = job.get('end') or (max(duration - 30, job['start'][1] + job['context']), duration - 2.5)
    if end_range[1] <= end_range[0] or job['start'][1] <= job['start'][0]:
        raise SystemExit(f'audio: {duration:.1f} s is too short for a loop with these ranges; give --start and --end')
    cost, start, end = find_loop(x, job['start'], end_range, job['context'])
    s, e, match = refine(x, start, end)
    fade = int(CROSSFADE * SR)
    body = x[:, :e].copy()
    ramp = np.sin(np.linspace(0, np.pi / 2, fade)) ** 2
    body[:, e - fade: e] = x[:, e - fade: e] * (1 - ramp) + x[:, s - fade: s] * ramp
    write_wav(job['out'], normalise(body))
    return {'start': round(s / SR, 4), 'end': round(e / SR, 4), 'duration': round(duration, 2), 'cost': round(float(cost), 4), 'match': round(float(match), 3)}


JOBS = {'synth': synth, 'process': process, 'loop': loop}

if __name__ == '__main__':
    job = json.loads(sys.argv[1])
    print(json.dumps(JOBS[job['job']](job)))
