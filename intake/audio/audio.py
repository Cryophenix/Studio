import json
import sys
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import signal

from dsp import (SR, attack_decay, bandpass, brown, crackles, decode, highpass, limit, loudness_db, lowpass, normalise, phase_of, pink, reverb, saw,
                 seconds, stereo, timeline, trim_head, trim_tail, white, widen, write_wav)

HOP = 0.05
CROSSFADE = 0.08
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


def sample_layer(spec, sources):
    x = decode(sources / spec['file'])
    start = seconds(spec.get('start', 0))
    x = x[:, start: start + seconds(spec['length']) if 'length' in spec else None].copy()
    if spec.get('reverse'):
        x = x[:, ::-1].copy()
    if spec.get('rate', 1) != 1:
        ratio = Fraction(1 / spec['rate']).limit_denominator(64)
        x = signal.resample_poly(x, ratio.numerator, ratio.denominator, axis=1)
    x = filtered(x, spec)
    ramp = min(seconds(spec.get('attack', 0.002)), x.shape[1])
    x[:, :ramp] *= np.linspace(0, 1, ramp)
    return x


def made_layer(rng, spec, vary):
    attack, decay = spec.get('attack', 0.002), spec.get('decay', 0.2)
    t = timeline(spec.get('length', attack + decay * 6))
    n = len(t)
    kind = spec['kind']
    shift = rng.uniform(1 - vary, 1 + vary)
    if kind == 'tone':
        start = spec['from'] * shift
        end = spec.get('to', spec['from']) * shift
        freqs = end + (start - end) * np.exp(-t / spec.get('glide', 0.05))
        mono = WAVES[spec.get('wave', 'sine')](phase_of(freqs))
    elif kind == 'noise':
        mono = NOISES[spec.get('colour', 'white')](rng, n)
    elif kind == 'chime':
        mono = np.zeros(n)
        for k, note in enumerate(spec['notes']):
            tt = np.maximum(t - k * spec.get('gap', 0.1), 0)
            mono += sum(np.sin(2 * np.pi * note * shift * ratio * tt) * gain * np.exp(-tt / (decay / ratio ** 0.5)) for ratio, gain in CHIME) * np.minimum(tt / 0.002, 1.0) * (tt > 0)
        return stereo(filtered(mono, spec), spec.get('pan', 0))
    elif kind == 'crackle':
        mono = crackles(rng, n, spec.get('density', 1000), decay, spec.get('highpass', 1800), spec.get('lowpass', 9000))
        return stereo(mono, spec.get('pan', 0))
    else:
        raise SystemExit(f"audio: a layer's kind is tone, noise, chime, crackle or sample, not {kind}")
    return stereo(filtered(mono * attack_decay(t, attack, decay), spec), spec.get('pan', 0))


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
            x = sample_layer(spec, sources) if spec['kind'] == 'sample' else made_layer(rng, spec, recipe.get('vary', 0))
            parts.append((spec.get('at', 0), x * spec.get('gain', 1)))
        x = mix(parts)
        if recipe.get('width'):
            x = widen(x, recipe['width'])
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
