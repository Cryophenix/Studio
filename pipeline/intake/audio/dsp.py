import subprocess
import wave

import numpy as np
from scipy import signal

SR = 48000
PEAK = 10 ** (-1.0 / 20)


def seconds(t):
    return int(round(t * SR))


def timeline(duration):
    return np.arange(seconds(duration)) / SR


def decode(path, channels=2):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 's16le', '-ac', str(channels), '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return (np.frombuffer(raw, np.int16) / 32768).reshape(-1, channels).T.copy()


def write_wav(path, x):
    if x.ndim == 1:
        x = stereo(x)
    with wave.open(str(path), 'wb') as out:
        out.setnchannels(x.shape[0])
        out.setsampwidth(2)
        out.setframerate(SR)
        out.writeframes((np.clip(x.T, -1, 1) * 32767).astype('<i2').tobytes())


def white(rng, n):
    return rng.standard_normal(n)


def pink(rng, n):
    spectrum = np.fft.rfft(rng.standard_normal(n))
    freqs = np.fft.rfftfreq(n, 1 / SR)
    freqs[0] = freqs[1]
    out = np.fft.irfft(spectrum / np.sqrt(freqs), n)
    return out / np.max(np.abs(out))


def brown(rng, n):
    out = highpass(np.cumsum(rng.standard_normal(n)), 20, 1)
    return out / np.max(np.abs(out))


def lowpass(x, cutoff, order=2):
    return signal.sosfilt(signal.butter(order, min(cutoff, SR * 0.45), 'lowpass', fs=SR, output='sos'), x)


def highpass(x, cutoff, order=2):
    return signal.sosfilt(signal.butter(order, cutoff, 'highpass', fs=SR, output='sos'), x)


def bandpass(x, low, high, order=2):
    return signal.sosfilt(signal.butter(order, [low, min(high, SR * 0.45)], 'bandpass', fs=SR, output='sos'), x)


def swept(x, cutoffs, q=0.8, band=False):
    out = np.zeros(len(x))
    low = mid = 0.0
    tune = 2 * np.sin(np.pi * np.minimum(cutoffs, SR * 0.22) / SR)
    for i, (value, f) in enumerate(zip(x.tolist(), tune.tolist())):
        high = value - low - mid / q
        mid += f * high
        low += f * mid
        out[i] = mid if band else low
    return out


def swept_each(x, cutoffs, q=0.8, band=False):
    if x.ndim == 1:
        return swept(x, cutoffs, q, band)
    return np.stack([swept(side, cutoffs, q, band) for side in x])


def vocoded(mono, factor, size=2048):
    hop = size // 4
    window = np.hanning(size)
    padded = np.pad(mono, (size, size))
    count = (len(padded) - size) // hop + 1
    frames = np.fft.rfft(padded[np.arange(size)[None, :] + hop * np.arange(count)[:, None]] * window, axis=1)
    magnitude, angle = np.abs(frames), np.angle(frames)
    expected = 2 * np.pi * hop * np.arange(size // 2 + 1) / size
    steps = np.arange(0, count - 1, 1 / factor)
    out = np.zeros(len(steps) * hop + size)
    phase = angle[0].copy()
    for k, step in enumerate(steps):
        i, share = int(step), step - int(step)
        level = magnitude[i] * (1 - share) + magnitude[i + 1] * share
        out[k * hop: k * hop + size] += np.fft.irfft(level * np.exp(1j * phase), size) * window
        drift = angle[i + 1] - angle[i] - expected
        phase += expected + drift - 2 * np.pi * np.round(drift / (2 * np.pi))
    start = int(round(size * factor))
    return out[start: start + int(round(len(mono) * factor))] / 1.5


def stretched(x, factor):
    return np.stack([vocoded(side, factor) for side in x])


def echo(x, taps, cutoff):
    reach = max(seconds(delay) for delay, _ in taps)
    out = np.zeros((2, x.shape[1] + reach))
    out[:, : x.shape[1]] += x
    dull = lowpass(x, cutoff)
    for delay, gain in taps:
        lag = seconds(delay)
        out[:, lag: lag + x.shape[1]] += dull * gain
    return out


def phase_of(freqs):
    return 2 * np.pi * np.cumsum(freqs) / SR


def saw(phase):
    return 2 * ((phase / (2 * np.pi)) % 1.0) - 1


def attack_decay(t, rise, tau):
    return np.minimum(t / max(rise, 1e-6), 1.0) * np.exp(-np.maximum(t - rise, 0) / tau)


def crackles(rng, n, density, tau, low, high):
    t = np.arange(n) / SR
    rate = density * np.exp(-t / tau)
    impulses = (rng.random(n) < rate / SR) * rng.choice([-1.0, 1.0], n) * (0.3 + rng.random(n))
    kernel_t = np.arange(seconds(0.004)) / SR
    kernel = np.exp(-kernel_t / 0.0007) * rng.standard_normal(len(kernel_t))
    return bandpass(signal.fftconvolve(impulses, kernel)[:n], low, high)


def impulse_response(rng, duration, tau, damp):
    t = timeline(duration)
    sides = [lowpass(rng.standard_normal(len(t)) * np.exp(-t / tau), damp) for _ in range(2)]
    sides[0][: seconds(0.012)] *= np.linspace(0, 1, seconds(0.012))
    sides[1][: seconds(0.017)] *= np.linspace(0, 1, seconds(0.017))
    return np.stack(sides) / np.sqrt(np.sum(sides[0] ** 2))


def reverb(rng, x, wet, duration=2.2, tau=0.5, damp=5000):
    ir = impulse_response(rng, duration, tau, damp)
    out = np.zeros((2, x.shape[1] + ir.shape[1] - 1))
    out[:, : x.shape[1]] += x * (1 - wet)
    for side in range(2):
        out[side] += signal.fftconvolve(x[side], ir[side]) * wet
    return out


def pan_path(pan, n):
    return np.linspace(pan[0], pan[1], n) if isinstance(pan, (list, tuple)) else pan


def stereo(mono, pan=0.0):
    angle = (pan_path(pan, len(mono)) + 1) * np.pi / 4
    return np.stack([mono * np.cos(angle), mono * np.sin(angle)]) * np.sqrt(2)


def panned(x, pan):
    angle = (pan_path(pan, x.shape[1]) + 1) * np.pi / 4
    return np.stack([x[0] * np.cos(angle), x[1] * np.sin(angle)]) * np.sqrt(2)


def widen(x, spread):
    lag = max(1, seconds(spread))
    right = np.concatenate([np.zeros(lag), x[1][: x.shape[1] - lag]])
    return np.stack([x[0], right])


def trim_head(x, floor=10 ** (-45 / 20)):
    loud = np.where(np.max(np.abs(x), axis=0) > floor * np.max(np.abs(x)))[0]
    start = max(0, loud[0] - seconds(0.005)) if len(loud) else 0
    x = x[:, start:].copy()
    ramp = min(seconds(0.003), x.shape[1])
    x[:, :ramp] *= np.linspace(0, 1, ramp)
    return x


def trim_tail(x, floor=10 ** (-70 / 20)):
    loud = np.where(np.max(np.abs(x), axis=0) > floor)[0]
    x = x[:, : loud[-1] + seconds(0.02)] if len(loud) else x
    fade = min(seconds(0.03), x.shape[1])
    x[:, -fade:] *= np.linspace(1, 0, fade)
    return x


def loudness_db(x, floor_db=-40.0):
    mono = x.mean(axis=0)
    hop = seconds(0.02)
    frames = mono[: len(mono) // hop * hop].reshape(-1, hop)
    levels = 10 * np.log10(np.mean(frames ** 2, axis=1) + 1e-12)
    loud = levels[levels > levels.max() + floor_db]
    return 10 * np.log10(np.mean(10 ** (loud / 10)))


def limit(x):
    peak = np.max(np.abs(x))
    return x * (PEAK / peak) if peak > PEAK else x


def normalise(x):
    return x * (PEAK / max(np.max(np.abs(x)), 1e-9))
