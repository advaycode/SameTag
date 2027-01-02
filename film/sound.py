"""The sound of the film: a score written for it, the sounds of what is seen, and the voice on top.

    python film/sound.py            film/out/sound/soundtrack.wav, no-voice.wav, stems, report.json, sheet.png

Everything is synthesised here: plucked strings, a felt piano, paper, cloth, steel. No samples, no loops.
The theme is four notes, D G A B. The film stops before the fourth one again and again. It comes when the
hole is filled. Later every coat that moves on is one of them, and the fourth one is for the kid who had none.
"""
import json
import math
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, lfilter, resample_poly, sosfilt

HERE = Path(__file__).resolve().parent
OUT = HERE / "out" / "sound"
# The limiter and the loudness meter are from another library, which is not in here. MIXER says where.
sys.path[:0] = [os.environ.get("MIXER") or str(HERE.parents[1] / "mograph" / "audio" / "mix")]
import mix as kit  # noqa: E402

SR = 48000
PLAN = json.loads((HERE / "plan.json").read_text("utf8"))
SCENES = {s["name"]: s for s in PLAN["scenes"]}
LONG = PLAN["seconds"]
N = int(round(LONG * SR))
BEAT = 60 / PLAN["bpm"]
BAR = 4 * BEAT
# It begins three times: at the coat drive, with the small coats, and for the last time in another winter.
MUSIC, AGAIN, ONCE = PLAN["music"]
CUES = json.loads((HERE / "cues.json").read_text("utf8")) if (HERE / "cues.json").exists() else {}
rng = np.random.default_rng(27)


def at(scene, cue=0.0):
    """Seconds of the film. Things that were seen in the recording are in cues.json."""
    s = SCENES[scene]
    if isinstance(cue, str):
        cue = CUES.get(scene, {}).get(cue, s["cues"].get(cue))
    return s["start"] + cue


def bars(scene):
    return SCENES[scene]["seconds"] / BAR


# ------------------------------------------------------------------ small tools
def db(x):
    return 10 ** (x / 20)


def axis(d):
    return np.arange(int(SR * d)) / SR


def band(y, lo=None, hi=None, order=2):
    if lo and hi:
        return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), y)
    return sosfilt(butter(order, lo or hi, "high" if lo else "low", fs=SR, output="sos"), y)


def noise(d):
    return rng.standard_normal(int(SR * d))


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def fade(y, a=0.004, b=0.02):
    y = y.copy()
    i, j = int(SR * a), int(SR * b)
    if i:
        y[:i] *= np.linspace(0, 1, i)
    if j:
        y[-j:] *= np.linspace(1, 0, j)
    return y


def modes(d, parts):
    """Struck things: (frequency, level, seconds until it is 60 dB down)."""
    t = axis(d)
    return sum(g * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * 10 ** (-3 * t / long) for f, g, long in parts)


class Bus:
    def __init__(self):
        self.y = np.zeros((N + SR * 6, 2))

    def put(self, y, t, gain=0.0, pan=0.0):
        i = int(round(t * SR))
        if i < 0:
            y, i = y[-i:], 0
        n = min(len(y), len(self.y) - i)
        if n <= 0:
            return
        th = (pan + 1) * math.pi / 4
        g = np.array([math.cos(th), math.sin(th)]) * math.sqrt(2) * db(gain)
        self.y[i : i + n] += (y[:n, None] if y.ndim == 1 else y[:n]) * g


def room(y, seconds, wet, tone=5000, before=0.012, seed=5):
    """Two different walls, left and right."""
    r = np.random.default_rng(seed)
    n = int(SR * seconds)
    out = []
    for c in range(2):
        ir = r.standard_normal(n) * 10 ** (-3 * np.arange(n) / n)
        ir = band(band(ir, hi=tone, order=1), lo=180, order=1)
        ir /= np.sqrt(np.sum(ir**2))
        out.append(fftconvolve(y[:, c], np.concatenate([np.zeros(int(SR * before)), ir]))[: len(y)])
    return y + np.stack(out, 1) * wet


def ride(points, n=None):
    """A gain that goes from mark to mark: [(seconds, dB)]."""
    t = np.arange(n or N) / SR
    return db(np.interp(t, [p[0] for p in points], [p[1] for p in points]))


# ------------------------------------------------------------------ instruments
BODY = None


PLUCKED = {}


def string(midi, vel=0.7, long=3.2, bright=0.5, mute=False):
    """Every note three times, a little different each time, and then in turn: nobody plucks twice the same."""
    soft = round(min(1.0, max(0.1, vel)) * 5) / 5
    turn = PLUCKED.setdefault((midi, soft, long, round(bright, 1), mute), [])
    if len(turn) < 3:
        turn.append(pluck(midi, soft, long, round(bright, 1), mute) / soft)
    else:
        turn.append(turn.pop(0))
    return turn[-1] * vel


def pluck(midi, vel, long, bright, mute):
    """A plucked nylon string: a tuned loop with a little damping, and a wooden body."""
    global BODY
    f = hz(midi)
    period = SR / f
    damp = 0.36 if not mute else 0.5
    n = int(period - damp - 1e-6)
    part = period - damp - n
    taps = np.convolve([1 - damp, damp], [1 - part, part])
    ring = (0.42 if mute else long * (1.25 - 0.011 * (midi - 40))) or 0.2
    g = 10 ** (-3 / (f * max(0.15, ring)))
    a = np.zeros(n + 3)
    a[0] = 1
    a[n : n + 3] -= g * taps
    d = min(ring * 1.1, 4.5)
    x = np.zeros(int(SR * d))
    burst = rng.uniform(-1, 1, int(period) + 1)
    burst = lfilter([1 - 0.55 + 0.3 * bright * vel], [1, -(0.55 - 0.3 * bright * vel)], burst)  # a fingertip, not a pick
    where = max(1, int(period * 0.17))
    x[: len(burst)] += burst
    x[where : where + len(burst)] -= 0.8 * burst
    y = lfilter([1], a, x)
    if BODY is None:
        t = axis(0.16)
        BODY = sum(k * np.sin(2 * np.pi * q * t) * np.exp(-t * w) for q, k, w in [(98, 0.5, 26), (196, 0.7, 34), (287, 0.35, 45), (412, 0.3, 60), (590, 0.16, 80)])
        BODY *= 0.06
        BODY[0] += 1
    y = fftconvolve(y, BODY)[: len(y)]
    y = band(y, hi=2600 + 5200 * bright * vel, order=1)
    y /= np.max(np.abs(y)) + 1e-9
    return fade(y, 0.001, 0.08) * vel


def felt(midi, vel=0.6, long=4.0):
    """A piano with a strip of felt between hammer and string."""
    f = hz(midi)
    t = axis(long)
    y = np.zeros_like(t)
    for k in range(1, 9):
        fk = f * k * math.sqrt(1 + 0.00035 * k * k)
        if fk > 9000:
            break
        level = k ** -(2.3 - 0.7 * vel)
        fall = 6.5 / (1 + 0.55 * k) * (1.15 - 0.006 * (midi - 48))
        for off, share in ((-0.35, 0.5), (0.4, 0.5)):
            y += share * level * np.sin(2 * np.pi * fk * 2 ** (off / 1200) * t + rng.uniform(0, 6.28)) * 10 ** (-3 * t / max(0.5, fall))
    y *= np.minimum(1, t / 0.009)
    hammer = band(noise(0.05), 90, 500) * np.exp(-axis(0.05) * 90) * 0.10
    y[: len(hammer)] += hammer
    return fade(y / 1.6, 0.001, 0.4) * vel


def bass(midi, vel=0.6, long=1.1):
    t = axis(long + 0.3)
    f = hz(midi)
    y = np.sin(2 * np.pi * f * t) * np.exp(-t * 2.0) + 0.42 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 3.4) + 0.14 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 6)
    y *= np.minimum(1, t / 0.008) * np.where(t < long, 1, np.exp(-(t - long) * 22))
    return fade(y, 0, 0.05) * vel


def glass(midi, vel=0.5, long=2.6):
    f = hz(midi)
    return fade(modes(long, [(f, 1, long), (f * 2.76, 0.28, long * 0.45), (f * 5.4, 0.1, long * 0.2)]), 0.002, 0.2) * vel * 0.6


def bows(notes, long, rise, fall, vel=0.5, tone=1500):
    """Many quiet strings."""
    t = axis(long)
    y = np.zeros((len(t), 2))
    for m in notes:
        for v in range(5):
            f = hz(m) * 2 ** (rng.uniform(-7, 7) / 1200)
            ph = 2 * np.pi * np.cumsum(f * (1 + 0.0022 * np.sin(2 * np.pi * (4.6 + 0.3 * v) * t + v * 1.7) * np.minimum(1, t / 1.5))) / SR + rng.uniform(0, 6.28)
            saw = sum(np.sin(ph * k) / k for k in range(1, 13) if f * k < 9000)
            p = rng.uniform(-0.7, 0.7)
            y += saw[:, None] * np.array([math.sqrt((1 - p) / 2), math.sqrt((1 + p) / 2)])
    y = np.stack([band(y[:, c], hi=tone, order=1) for c in range(2)], 1)
    shape = np.minimum(1, t / rise) ** 1.5 * np.minimum(1, np.maximum(0, (long - t) / fall)) ** 1.3
    return y * shape[:, None] * vel / (5 * math.sqrt(len(notes))) * 0.9


def egg(vel):
    d = 0.075
    return fade(band(noise(d), 4200, 11000) * np.sin(np.pi * np.minimum(1, axis(d) / d)) ** 2, 0.002, 0.02) * vel * 0.35


def foot(vel):
    t = axis(0.3)
    return fade(np.sin(2 * np.pi * np.cumsum(46 + 40 * np.exp(-t * 32)) / SR) * np.exp(-t * 15) + band(noise(0.3), 60, 320) * np.exp(-t * 46) * 0.35, 0.002, 0.05) * vel


# ------------------------------------------------------------------ what is seen
def clack(size=1.0):
    """A hanger's hook on a steel bar, and the wood under it."""
    y = modes(0.5, [(1870 * r, g, l) for r, g, l in [(1, 0.55, 0.16), (1.63, 0.5, 0.12), (2.41, 0.42, 0.09), (3.37, 0.26, 0.07), (4.6, 0.16, 0.05)]])
    y += modes(0.5, [(330, 0.5, 0.07), (610, 0.34, 0.05)]) * size
    k = band(noise(0.012), 1500) * np.exp(-axis(0.012) * 400)
    y[: len(k)] += k * 0.6
    return fade(y, 0.0008, 0.1) * 0.5


def slide(d=0.36, up=True):
    """The hook running along the bar."""
    t = axis(d) / d
    y = band(noise(d), 1700, 7200) * 0.5 + band(noise(d), 2500, 3300, 2) * 0.9
    y *= 0.72 + 0.28 * np.sin(2 * np.pi * np.cumsum(70 + 90 * (t if up else 1 - t)) / SR)
    return fade(y * np.sin(np.pi * t**0.8) ** 1.5, 0.01, 0.05) * 0.42


def cloth(d=0.5, low=260, high=2600):
    t = axis(d) / d
    y = band(noise(d), low, high) * (np.sin(np.pi * t**0.65) ** 2)
    rub = np.interp(np.linspace(0, 1, len(t)), np.linspace(0, 1, 26), rng.uniform(0.35, 1, 26))
    return fade(y * rub, 0.01, 0.05) * 0.6


def air(d=0.8, up=True, low=220, high=2400):
    """Something goes by."""
    t = axis(d) / d
    x = noise(d)
    parts = []
    for i, c in enumerate(np.geomspace(low, high, 9)):
        where = (i / 8) if up else 1 - i / 8
        parts.append(band(x, c * 0.8, min(c * 1.25, 20000), 1) * np.exp(-(((t - 0.18 - 0.6 * where) / 0.24) ** 2)))
    return fade(sum(parts), 0.02, 0.08) * 0.5


def card(d=0.16):
    """A stiff piece of card, flicked."""
    t = axis(d)
    y = band(noise(d), 900, 7000) * (np.exp(-((t - 0.022) / 0.01) ** 2) + 0.7 * np.exp(-((t - 0.075) / 0.013) ** 2))
    y += modes(d, [(420, 0.18, 0.06), (870, 0.12, 0.04)])
    return fade(y, 0.002, 0.03) * 0.7


def rip(d=0.62):
    """Card tearing along a perforation: many small breaks, closer and closer."""
    n = int(SR * d)
    y = np.zeros(n)
    t = 0.0
    while t < d - 0.03:
        u = t / d
        one = band(noise(0.014), 900 + 700 * u, 8500, 1) * np.exp(-axis(0.014) * rng.uniform(260, 620))
        i = int(t * SR)
        m = min(len(one), n - i)
        y[i : i + m] += one[:m] * rng.uniform(0.45, 1) * (0.65 + 0.35 * math.sin(math.pi * u))
        t += rng.uniform(0.7, 1.3) * (0.0125 - 0.006 * u)
    y += band(noise(d), 1400, 6500) * np.sin(np.pi * axis(d) / d) ** 1.2 * 0.22
    return fade(y, 0.002, 0.06) * 0.62


def tap(low=1.0):
    y = modes(0.12, [(185, 0.8 * low, 0.05), (410, 0.4, 0.035), (1250, 0.12, 0.02)])
    k = band(noise(0.006), 1800, 9000) * np.exp(-axis(0.006) * 700)
    y[: len(k)] += k * 0.22
    return fade(y, 0.0008, 0.03) * 0.6


def key():
    y = modes(0.07, [(620, 0.3, 0.025), (1900, 0.25, 0.018), (3100, 0.16, 0.012)])
    k = band(noise(0.008), 1500, 9000) * np.exp(-axis(0.008) * 520)
    y[: len(k)] += k * 0.5
    return fade(y, 0.0005, 0.02) * 0.4


def tock(high=False):
    f = 2350 if high else 1760
    return fade(modes(0.09, [(f, 0.5, 0.035), (f * 1.52, 0.3, 0.025), (f * 0.5, 0.35, 0.03)]), 0.0005, 0.02) * 0.36


def stroke(d=0.5):
    """A line drawn under words with a felt pen."""
    t = axis(d) / d
    y = band(noise(d), 1300, 5600) * 0.8 + band(noise(d), 380, 900, 1) * 0.35
    grain = np.interp(np.linspace(0, 1, len(t)), np.linspace(0, 1, max(8, int(d * 46))), rng.uniform(0.55, 1, max(8, int(d * 46))))
    return fade(y * grain * np.minimum(1, t / 0.08) * np.minimum(1, (1 - t) / 0.16) ** 0.7, 0.004, 0.03) * 0.3


def stamp():
    """A rubber stamp on card on a counter."""
    y = modes(0.3, [(96, 1.0, 0.12), (171, 0.7, 0.09), (355, 0.35, 0.05)])
    k = band(noise(0.05), 300, 3800) * np.exp(-axis(0.05) * 95)
    y[: len(k)] += k * 0.55
    return fade(y, 0.001, 0.05) * 0.62


def creak(d=1.4, f0=210, f1=330):
    """A hinge: it sticks and slips."""
    n = int(SR * d)
    u = np.arange(n) / n
    rate = np.interp(u, [0, 0.25, 0.6, 1], [26, 48, 62, 34]) * (1 + 0.12 * np.interp(u, np.linspace(0, 1, 14), rng.uniform(-1, 1, 14)))
    ticks = np.diff(np.floor(np.cumsum(rate) / SR), prepend=0) > 0
    x = np.zeros(n)
    x[ticks] = rng.uniform(0.5, 1, int(ticks.sum()))
    y = sum(g * lfilter([1], [1, -2 * r * math.cos(2 * math.pi * f / SR), r * r], x) for f, r, g in [(f0 * 2.1, 0.9965, 0.4), (f1 * 3.3, 0.9955, 0.35), (1730, 0.991, 0.3), (2900, 0.985, 0.2)])
    y /= np.max(np.abs(y)) + 1e-9
    return fade(y * np.sin(np.pi * np.clip(u, 0, 1) ** 0.7) ** 1.1, 0.02, 0.15) * 0.4


def latch(open_=True):
    y = modes(0.25, [(240, 0.8, 0.07), (520, 0.5, 0.05), (1430, 0.36, 0.05), (2620, 0.22, 0.04)])
    y2 = modes(0.25, [(190, 0.7, 0.08), (1180, 0.3, 0.05), (3050, 0.2, 0.03)])
    gap = int(SR * (0.075 if open_ else 0.05))
    out = np.zeros(len(y) + gap)
    out[: len(y)] += y * (0.7 if open_ else 1)
    out[gap:] += y2 * (1 if open_ else 0.6)
    return fade(out, 0.0008, 0.05) * 0.42


def wind(d, low=130, high=760):
    n = int(SR * d)
    y = np.stack([band(band(rng.standard_normal(n), low, high, 1), hi=1100, order=2) for _ in range(2)], 1)
    k = int(d * 1.4) + 3
    gust = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, k), rng.uniform(0.3, 1, k))
    whistle = band(rng.standard_normal(n), 540, 620, 2) * np.interp(np.linspace(0, 1, n), np.linspace(0, 1, k), rng.uniform(0, 1, k)) ** 3 * 0.9
    return (y * gust[:, None] + whistle[:, None] * 0.5) * 0.42


def hush(d, tone=420):
    """A quiet room."""
    n = int(SR * d)
    y = np.stack([band(rng.standard_normal(n), 40, tone, 1) for _ in range(2)], 1) * 0.2
    k = int(SR * 0.18)  # never a hard edge
    y[:k] *= np.linspace(0, 1, k)[:, None]
    y[-k:] *= np.linspace(1, 0, k)[:, None]
    return y


def crunch(soft=1.0):
    """One boot in the snow: it gives way in small steps."""
    d = 0.19
    t = axis(d)
    n = len(t)
    grain = np.repeat(rng.uniform(0, 1, n // 130 + 1) ** 2.2, 130)[:n]
    return fade((band(noise(d), 320, 4200, 1) * grain * np.exp(-(((t - 0.045) / 0.05) ** 2)) + band(noise(d), 90, 300, 1) * 0.7 * np.exp(-t * 40)) * soft, 0.002, 0.03) * 0.55


def running(d, rate, seed, left, right):
    """Somebody runs by, from `left` to `right` (-1 to 1), with so many steps in a second."""
    r = np.random.default_rng(seed)
    out = np.zeros((int(SR * d), 2))
    t = 0.02
    while t < d - 0.2:
        u = t / d
        y = crunch(0.7 + 0.3 * r.random()) * math.sin(math.pi * (0.12 + 0.76 * u))
        i, a = int(t * SR), (left + (right - left) * u + 1) * math.pi / 4
        out[i : i + len(y)] += y[:, None] * np.array([math.cos(a), math.sin(a)])
        t += r.uniform(0.9, 1.1) / rate
    return out


def puff(size=1.0):
    """A snowball that bursts."""
    d = 0.4
    t = axis(d)
    y = band(noise(d), 240, 2600, 1) * np.exp(-t * 26) + band(noise(d), 60, 240) * 2.4 * np.exp(-t * 34)
    bits = band(noise(d), 2200, 6500, 1) * np.repeat(rng.uniform(0, 1, len(t) // 260 + 1) ** 5, 260)[: len(t)] * np.exp(-(((t - 0.13) / 0.09) ** 2))
    return fade(y + bits * 0.5, 0.001, 0.1) * 0.6 * size


def pane():
    """A snowball against a window, heard from inside. It rattles in its frame."""
    y = modes(0.6, [(92, 1.0, 0.09), (148, 0.8, 0.08), (231, 0.55, 0.06), (1340, 0.10, 0.07), (2170, 0.07, 0.05)])
    k = puff(1.2)
    y[: len(k)] += band(k, hi=1400) * 1.3 + k * 0.25
    for t, v in ((0.055, 0.30), (0.10, 0.18), (0.14, 0.10)):
        m = modes(0.12, [(1750, 0.5, 0.02), (640, 0.7, 0.03)])
        i = int(t * SR)
        y[i : i + len(m)] += m[: len(y) - i] * v
    return fade(y, 0.001, 0.15) * 0.8


# ------------------------------------------------------------------ the score
G, FS, E, C, D, AM = "G", "D/F#", "Em7", "Cadd9", "Dsus", "Am7"
CHORDS = {
    # the thumb's two notes, then four strings above them
    G: (43, 50, [55, 59, 62, 67]),
    FS: (42, 45, [57, 62, 66, 69]),
    E: (40, 47, [55, 59, 62, 67]),
    C: (48, 43, [55, 60, 62, 67]),
    D: (50, 45, [57, 62, 67, 69]),
    AM: (45, 52, [57, 60, 64, 67]),
}
ROUND = [G, FS, E, C]
# eighth notes: which string, how hard. "b" is the thumb.
ROLL = [("b", 0.9), (1, 0.5), (2, 0.62), (3, 0.72), ("5", 0.7), (1, 0.5), (3, 0.62), (2, 0.5)]
CALM = [("b", 0.8), None, (2, 0.5), None, (1, 0.5), None, (3, 0.55), None]


def play(bus, start, bars, pattern, vel=0.6, up=0, chords=ROUND, first=0, mute=False, bright=0.5, until=None):
    """`bars` may be broken: it stops there."""
    eighth = BEAT / 2
    for i in range(int(round(bars * 8))):
        b, e = divmod(i, 8)
        note = pattern[e % len(pattern)]
        t = start + i * eighth + (0.012 if e % 2 else 0) + rng.normal(0, 0.0035)
        if note is None or (until and t >= until):
            continue
        low, other, high = CHORDS[chords[(first + b) % len(chords)]]
        which, hard = note
        midi = low if which == "b" else (other if which == "5" else high[which])
        thumb = which in ("b", "5")
        bus.put(string(midi + (0 if thumb else up), vel * hard * rng.uniform(0.92, 1.05), bright=bright * (0.7 if thumb else 1), mute=mute), t, -7, -0.16 if thumb else 0.1 + 0.07 * (which if isinstance(which, int) else 0))


# The coats of the grown-ups have gone by.
STOP = SCENES["sizes"]["cues"]["stop"]
# Two coats one way, and then back to the first one. See film/shots.mjs.
SWINGS = SCENES["rail"]["cues"]["swings"]
# When each of the four coats is on its new hook. The last one is in the next picture.
LANDS = [SCENES["pool"]["start"] + t for t in SCENES["pool"]["cues"]["lands"]]
# The paper tags with a place or the number of a step: when each comes down, and when it goes up again. See film/cut.py and film/steps.mjs.
SIGNS = {"hall": (0.5, 3.4), "sizes": (0.35, 3.4), "drive": (1.6, 2.4), "rail": (0.1, 3.6), "photos": (0.1, 3.6), "you": (0.75, 3.6), "tear": (0.1, 3.6), "door": (0.1, 3.6), "kids": (2.6, 2.7), "evening": (0.25, 3.0), "pool": (SCENES["pool"]["cues"]["goes"] - 0.25, 2.5), "next": (0.0, 2.6)}


def compose():
    guitar, keys, low, beat, strings = Bus(), Bus(), Bus(), Bus(), Bus()

    def pulse(t, bars, chord, vel=0.5, eggs=0.5, feet=0.0):
        """What keeps time under the guitar: a low note, a shaker, a foot."""
        low.put(bass(CHORDS[chord][0], vel, 1.5), t, -8)
        for e in range(int(round(bars * 8))):
            if eggs:
                beat.put(egg(eggs if e % 2 else eggs * 0.56), t + e * BEAT / 2 + 0.006, -14, 0.32)
        if feet:
            beat.put(foot(feet), t, -9)
            beat.put(foot(feet * 0.6), t + 2 * BEAT, -11)

    # --- before the music: three notes of the theme, never the fourth. A coat is too small now,
    # and later there is a question
    for t, m, v in [(at("hall", "hall3.end") + 0.06, 62, 0.28), (at("hall", "hall3.end") + 0.46, 67, 0.28), (at("hall", "hall3.end") + 0.88, 69, 0.3)]:
        keys.put(felt(m, v, 5), t, -8)
    keys.put(felt(50, 0.3, 5), at("sizes", STOP + 0.1), -8)
    strings.put(bows([38, 45], 7.4, 3.0, 2.6, 0.3, 600), at("sizes", "sizes2") + 1.4, -9)
    for t, m, v in [(0.1, 62, 0.32), (0.58, 67, 0.32), (1.06, 69, 0.36)]:
        keys.put(felt(m, v, 5), at("sizes", "sizes3.end") + t, -7)
    # The tag turns in the snow, and something begins
    strings.put(bows([50, 57, 62], 3.4, 2.4, 0.9, 0.34, 1100), MUSIC - 2.5, -9)

    # --- a big coat at the coat drive, and what its tag says
    d0 = at("drive")
    play(guitar, d0, bars("drive"), CALM, 0.6, chords=[G, FS, E, C, D], bright=0.44)
    for n, k in enumerate([FS, E, C], 1):
        low.put(bass(CHORDS[k][0], 0.4, 1.9), d0 + n * BAR, -9)
    keys.put(glass(74, 0.4, 3), at("drive", "big"), -13, 0.1)

    # --- how it works: the same tag on a website, its name, four steps
    h0 = at("how")
    cue = SCENES["how"]["cues"]
    play(guitar, h0, 1, [("b", 0.85), None, (2, 0.55), (3, 0.5), (1, 0.55), None, (3, 0.6), (2, 0.45)], 0.62, chords=[E], bright=0.5)
    pulse(h0, 1, E, 0.46, 0.3)
    keys.put(glass(79, 0.46, 3), at("how", "name"), -12, -0.25)
    play(guitar, h0 + BAR, 1.75, ROLL, 0.6, chords=[C, D], bright=0.54)
    pulse(h0 + BAR, 1, C, 0.5, 0.42)
    pulse(h0 + 2 * BAR, 0.75, D, 0.54, 0.54)
    for t, m in zip(cue["steps"], [74, 76, 79, 81]):
        keys.put(glass(m, 0.5, 2.2), h0 + t, -12, -0.35)

    # --- one coat after the other, two up and two down, to the first one
    r0 = at("rail")
    play(guitar, r0, bars("rail"), ROLL, 0.74, chords=[G, FS, E], bright=0.62)
    for n, k in enumerate([G, FS, E]):
        pulse(r0 + n * BAR, min(1, bars("rail") - n), k, 0.62, 0.72, 0.55 if n < 2 else 0)
        if n < 2:
            low.put(bass(CHORDS[k][1], 0.42, 0.5), r0 + n * BAR + 2.5 * BEAT, -9)
    for t, m in zip(SWINGS[:2], [74, 78]):
        keys.put(glass(m, 0.5), r0 + t, -13, 0.2)
    for i, (t, m) in enumerate(zip(SWINGS[2:], [74, 71])):
        keys.put(glass(m, 0.46, 2.0), r0 + t, -13.5, 0.15 - i * 0.2)

    # --- one photo, three coats, three pictures
    p0 = at("photos")
    c = SCENES["photos"]["cues"]
    play(guitar, p0, 2, [("b", 0.78), None, (2, 0.5), (3, 0.46), ("5", 0.5), None, (3, 0.52), (1, 0.42)], 0.58, chords=[C, G], bright=0.46)
    play(guitar, p0 + 2 * BAR, bars("photos") - 2, ROLL, 0.7, chords=[D, C], bright=0.58)
    for n, (k, eggs) in enumerate([(C, 0.3), (G, 0.36), (D, 0.54), (C, 0.62)]):
        pulse(p0 + n * BAR, min(1, bars("photos") - n), k, 0.5, eggs, 0.4 if n == 2 else 0)
    keys.put(glass(74, 0.44, 2.6), p0 + c["one"], -13, 0.0)
    for t, m, p in zip(c["coats"], [62, 66, 69], [-0.1, 0.1, 0.3]):
        keys.put(felt(m, 0.4, 3), p0 + t, -10, p)
    for t, m, p in zip(c["turns"], [74, 79, 81], [-0.2, 0.05, 0.3]):
        keys.put(glass(m, 0.56, 3), p0 + t + 0.06, -13, p)
    strings.put(bows([57, 62, 67, 69], 2.9, 0.7, 1.5, 0.32, 1300), p0 + c["turns"][0] - 0.3, -12)

    # --- the check: slower steps. A picture is wrong, and nobody plays until it is gone
    steps = [("b", 0.8), None, (2, 0.5), (3, 0.5), ("5", 0.6), None, (3, 0.5), None]
    q1 = at("check")
    wrong, gone = at("check", "wrong"), at("check", "colour")
    play(guitar, q1, (wrong - q1) / BAR, steps, 0.62, chords=[E, C, AM], bright=0.5, until=wrong - 0.05)
    play(guitar, gone, (at("you") - gone) / BAR, steps, 0.66, chords=[D], bright=0.5)
    for n, k in enumerate([E, C, AM]):
        low.put(bass(CHORDS[k][0], 0.5, 1.8), q1 + n * BAR, -8)
    low.put(bass(CHORDS[D][0], 0.5, 1.8), gone, -8)

    # --- at home: a piano, almost nothing while they are told what happens to their photo
    y0 = at("you")
    agree, worn = at("you", "agree"), at("you", "worn") + 0.13  # when the sleeve is past
    chords = [(0, [43, 59, 62], 0.4), (BAR, [40, 55, 59], 0.36), (2 * BAR, [48, 55, 62], 0.3), (3.5 * BAR, [48, 57], 0.2), (4.75 * BAR, [45, 60], 0.26)]
    for t, notes, v in chords:
        for i, m in enumerate(notes):
            keys.put(felt(m, v, 5), y0 + t + i * 0.035, -8, -0.1 + 0.1 * i)
    play(guitar, y0, 1.5, CALM, 0.42, chords=[G, E], bright=0.35)
    # They say yes, and it is asked for: a pulse that waits
    grid = MUSIC + math.ceil((agree + 0.1 - MUSIC) / (BEAT / 2)) * BEAT / 2
    play(guitar, grid, (worn - grid - 0.1) / BAR, [("b", 0.72), (1, 0.46), (2, 0.5), (1, 0.42), ("5", 0.62), (1, 0.44), (3, 0.5), (1, 0.42)], 0.6, mute=True, bright=0.6, chords=[E, AM, D], until=worn - 0.2)
    for n, k in enumerate([E, AM, D]):
        if grid + n * BAR < worn - 0.4:
            low.put(bass(CHORDS[k][0], 0.46, min(1.7, worn - grid - n * BAR)), grid + n * BAR, -9)
    lines = CUES.get("you", {}).get("lines") or {}
    for what, m in (("photo", 74), ("piece", 76), ("start", 79), ("check", 81)):
        if what in lines:
            keys.put(glass(m, 0.42, 2), at("you", lines[what]), -13, 0.35)
    # three notes, and the coat is on. The fourth one is still not there: the melody falls back
    for i, m in enumerate([62, 67, 69]):
        keys.put(felt(m, 0.36 + 0.03 * i, 3), worn - (3 - i) * BEAT, -9)
    for i, m in enumerate([48, 55, 62, 64, 67]):
        keys.put(felt(m, 0.52, 6), worn + i * 0.03, -6, -0.2 + i * 0.1)
    left = (at("tear") - worn) / BAR
    grid = MUSIC + math.ceil((worn + 0.3 - MUSIC) / BEAT) * BEAT
    play(guitar, grid, (at("tear") - grid) / BAR, ROLL, 0.55, chords=[C, G], bright=0.5)
    # It fills the film, and then the two photos it was made from are next to it
    keys.put(glass(79, 0.46, 3), at("worn") + 0.02, -13, 0.1)
    back = at("worn", "back")
    low.put(bass(CHORDS[G][0], 0.46, 1.8), grid + BAR, -9)
    for t, m, p in ((0.55, 74, -0.3), (0.86, 76, 0.0)):
        keys.put(glass(m, 0.4, 2.2), back + t, -14, p)
    low.put(bass(36, 0.7, 2.2), worn, -7)
    strings.put(bows([55, 60, 64, 67], left * BAR + 1.6, 0.9, 1.6, 0.36, 1200), worn - 0.1, -11)

    # --- the tag tears, and the music with it
    t0, tears = at("tear"), at("tear", "rip")
    play(guitar, t0, (tears - t0) / BAR + 0.05, CALM, 0.55, chords=[C, D], until=tears - 0.05)
    low.put(bass(48, 0.5, 2.0), t0, -9)
    for t, m in [(tears + 1.25, 62), (tears + 2.2, 67), (tears + 3.1, 69)]:
        keys.put(felt(m, 0.34, 6), t, -8, 0.05)
        keys.put(felt(m - 12, 0.22, 6), t, -10, -0.15)
    strings.put(bows([48, 55, 62], 6.6, 2.6, 2.4, 0.3, 850), tears + 0.6, -12)

    # --- the hole is filled: D, G, A, and at last B
    f0 = at("filled")
    there = at("filled", "there")
    strings.put(bows([50, 57], 4.6, 3.6, 0.7, 0.3, 700), max(f0, there - 4.1), -12)
    for t, m, v in [(there - 3 * BAR / 4 - 0.35, 62, 0.34), (there - 2 * BAR / 4 - 0.2, 67, 0.36), (there - BAR / 4, 69, 0.4)]:
        keys.put(felt(m, v, 5), t, -6)
    for i, m in enumerate([31, 43, 50, 55, 59, 62, 67, 71]):
        keys.put(felt(m, 0.86 if m == 71 else 0.66, 7), there + i * 0.012, -3.5, -0.25 + 0.07 * i)
    for i, m in enumerate([43, 50, 55, 59, 62, 67]):
        guitar.put(string(m, 0.75, 4.2, 0.6), there + i * 0.022, -6, -0.2 + 0.08 * i)
    keys.put(glass(83, 0.42, 4), there + 0.02, -10, 0.15)
    low.put(bass(31, 0.9, 2.6), there, -5)
    strings.put(bows([43, 55, 59, 62, 67, 71, 74], BAR + 2.2, 0.25, 3.0, 0.62, 1900), there - 0.05, -6.5)

    # --- the small coats: the same music, higher and lighter. Her mom asks, and there is a hanger without a coat: three
    # notes. With the coat comes the fourth, a small one. The large one has been, and the next is for somebody else
    e0 = at("evening")
    song = [G, C, E, D, G, D]
    long2 = (e0 - AGAIN) / BAR
    play(guitar, AGAIN, long2, ROLL, 0.62, up=12, chords=song, bright=0.55)
    for n, k in enumerate(song):
        pulse(AGAIN + n * BAR, min(1, long2 - n), k, 0.52, 0.5)
    for i, m in enumerate([74, 79, 81]):
        keys.put(glass(m, 0.5, 2.6), at("kids", "ask") + 0.4 + i * 0.5, -11, -0.25 + 0.1 * i)
    for y, g in ((glass(83, 0.55, 3.2), -10.5), (felt(71, 0.4, 4), -8)):
        keys.put(y, at("here") + 0.05, g, -0.1)

    # --- a children's home, and a peg without a coat: slower, and from a darker chord
    home = [E, C, AM, D]
    play(guitar, e0, (at("pool") - e0) / BAR, CALM, 0.52, chords=home, bright=0.38)
    for n, k in enumerate(home):
        low.put(bass(CHORDS[k][0], 0.34, 2.0 if n < 3 else 1.1), e0 + n * BAR, -10)
    strings.put(bows([52, 59, 64], 5.6, 1.6, 2.4, 0.3, 850), e0, -11)
    strings.put(bows([57, 60, 64], 4.4, 1.6, 1.8, 0.26, 950), e0 + 1.7 * BAR, -12)

    # --- the coat pool: from the first chord again. The yellow coat lands with the cut: D. Then the gray one goes along the
    # rail while it is still calm
    p1, w = at("pool"), at("pool", "walk")
    play(guitar, p1, 2, [("b", 0.8), None, (2, 0.5), (3, 0.44), ("5", 0.5), None, (3, 0.5), (1, 0.42)], 0.54, chords=[G, E], bright=0.46)
    play(guitar, p1 + 2 * BAR, (w - p1) / BAR - 2, CALM, 0.54, chords=[C, D], bright=0.44)
    for n, (k, long) in enumerate([(G, 2.0), (E, 2.0), (C, 2.0), (D, 2.2)]):
        low.put(bass(CHORDS[k][0], 0.4, long), p1 + n * BAR, -9.5)
    strings.put(bows([55, 60, 64, 67], 4.0, 1.2, 1.4, 0.3, 1300), at("pool", "big") - 0.4, -12)
    strings.put(bows([57, 62, 67], 2.9, 2.3, 0.4, 0.28, 1200), w - 2.8, -12)

    # --- who gets which: now they walk. G, then A. It gets fuller, and then for a breath there is nothing
    walk = [G, C, AM, D]
    last = LANDS[3]
    play(guitar, w, 4, ROLL, 0.6, chords=walk, bright=0.52, until=last - 0.34)
    for n, (k, eggs) in enumerate(zip(walk, [0.3, 0.36, 0.48, 0.58])):
        pulse(w + n * BAR, 1 if n < 3 else 0.85, k, 0.46 + 0.05 * n, eggs, 0.4 if n == 2 else 0)
    # Somebody speaks when they sound. So they are a little louder than they would be alone.
    for t, m, v in zip(LANDS, [62, 67, 69], [0.52, 0.56, 0.6]):
        keys.put(felt(m, v, 5), t, -1.5)
        keys.put(glass(m + 12, 0.44, 3.0), t, -9, 0.1)
    strings.put(bows([57, 62, 67], 2.4, 2.0, 0.25, 0.3, 1300), last - 2.6, -11)
    # The fourth coat, in the hallway, and the fourth note
    for i, m in enumerate([31, 43, 50, 55, 59, 62, 67, 71]):
        keys.put(felt(m, 0.95 if m == 71 else 0.66, 6), last + i * 0.012, -3, -0.25 + 0.07 * i)
    for i, m in enumerate([43, 50, 55, 59, 62, 67]):
        guitar.put(string(m, 0.72, 4.2, 0.55), last + i * 0.024, -6, -0.2 + 0.08 * i)
    keys.put(glass(83, 0.5, 4), last + 0.02, -9, 0.12)
    low.put(bass(31, 0.9, 2.6), last, -5)
    strings.put(bows([43, 55, 59, 62, 67, 71], 3.9, 0.3, 2.3, 0.62, 1900), last - 0.05, -6)

    # --- and then nobody plays: it is morning, and they are outside
    # --- another winter: the same music once more, and now it goes on until the end
    o0 = ONCE
    c = SCENES["next"]["cues"]
    play(guitar, o0, 1, ROLL, 0.7, chords=[G], bright=0.58)
    play(guitar, o0 + BAR, bars("next") - 1, ROLL, 0.7, chords=[C, C], bright=0.58)
    pulse(o0, 1, G, 0.56, 0.58, 0.45)
    pulse(o0 + BAR, bars("next") - 1, C, 0.56, 0.58, 0.45)
    for i, m in enumerate([74, 76, 79]):  # they grow
        keys.put(glass(m, 0.4, 2.0), o0 + c["grow"] + 0.1 + i * 0.28, -13, -0.1)
    for what, m, p in (("bigger", 62, 0.0), ("smaller", 67, 0.3)):
        keys.put(felt(m, 0.5, 5), o0 + c[what], -4, p)
        keys.put(glass(m + 12, 0.46, 3.0), o0 + c[what], -10.5, p)
    strings.put(bows([55, 60, 64, 67], 4.4, 1.4, 1.6, 0.36, 1400), o0 + BAR - 0.5, -11)

    # --- the end: D, G, A, and the two halves are one tag again: B. It stays, and there is one chord after the last word
    meet = at("end", "meet")
    play(guitar, at("end"), (meet - at("end")) / BAR, CALM, 0.55, chords=[D], bright=0.45)
    low.put(bass(38, 0.42, 1.8), at("end"), -9)
    for i, m in enumerate([62, 67, 69]):
        keys.put(felt(m, 0.44, 5), meet - (3 - i) * 0.5, -6)
    for i, m in enumerate([43, 50, 55, 59, 62]):
        guitar.put(string(m, 0.56, 4.0, 0.45), meet + i * 0.03, -8, -0.2 + 0.07 * i)
    for i, m in enumerate([43, 55, 62, 71]):
        keys.put(felt(m, 0.56 if m == 71 else 0.46, 5), meet + i * 0.014, -7)
    low.put(bass(31, 0.6, 2.4), meet, -9)
    strings.put(bows([55, 59, 62, 67], 2 * BAR + 0.8, 1.4, 1.6, 0.36, 1200), meet, -12)
    # the same four once more, quickly and small: one for each coat
    for m, t, p in zip((62, 67, 69, 71), SCENES["end"]["cues"]["kids"], (-0.05, 0.1, 0.25, 0.4)):
        keys.put(glass(m + 12, 0.5, 2.4), at("end", t), -11, p)
    play(guitar, meet + BEAT, 0.75, CALM[2:], 0.46, chords=[G], bright=0.4)
    play(guitar, meet + BAR, 1, CALM, 0.46, chords=[C], bright=0.4)
    play(guitar, meet + 2 * BAR, 0.75, CALM, 0.46, chords=[D], bright=0.4)
    for n, k in ((1, C), (2, D)):
        low.put(bass(CHORDS[k][0], 0.4, 2.0), meet + n * BAR, -10)
    z = meet + 2.75 * BAR
    for i, m in enumerate([31, 43, 50, 55, 59, 62, 67, 71]):
        keys.put(felt(m, 0.66 if m == 71 else 0.5, 6), z + i * 0.03, -5.5, -0.25 + 0.07 * i)
    for i, m in enumerate([43, 50, 55, 59, 62, 67]):
        guitar.put(string(m, 0.62, 4.4, 0.48), z + i * 0.035, -6, -0.2 + 0.07 * i)
    low.put(bass(31, 0.7, 2.6), z, -7)
    strings.put(bows([43, 55, 59, 62, 67], 3.4, 0.5, 2.0, 0.42, 1300), z - 0.2, -9)

    out = {}
    out["guitar"] = room(guitar.y, 1.5, 0.16, 4200)
    out["keys"] = room(keys.y, 2.4, 0.26, 3600, seed=6)
    out["low"] = low.y
    out["beat"] = room(beat.y, 0.6, 0.1, 6000, seed=7)
    out["strings"] = room(strings.y, 2.6, 0.3, 3200, seed=8)
    music = sum(out.values())[:N]
    return music, out


def effects():
    near, far, bed = Bus(), Bus(), Bus()
    # outside, at night
    for name, early, more, level in (("hole", 0.0, 0.7, -15), ("filled", 0.55, 0.5, -16), ("end", 0.5, 0.2, -20)):
        a, long = SCENES[name]["start"], SCENES[name]["seconds"]
        w = wind(long + early + more) * db(4.5)
        k = int(SR * (0.25 if name == "hole" else 0.7))
        w[:k] *= np.linspace(0, 1, k)[:, None]
        w[-int(SR * more) :] *= np.linspace(1, 0, int(SR * more))[:, None]
        if name == "filled":  # it goes quiet for the coat
            t = np.arange(len(w)) / SR - early
            there = SCENES["filled"]["cues"]["there"]
            w *= np.interp(t, [0, there - 2.6, there, there + 0.5, there + 3], [1, 1, 0.35, 0.16, 0.12])[:, None]
        bed.put(w, a - early, level)
    # somebody's hall closet. It is opened, and shut again
    shut = SCENES["hall"]["cues"]["shut"]
    bed.put(hush(SCENES["hall"]["seconds"] + 0.2, 300), at("hall"), -16)
    near.put(latch(), at("hall", 0.13), -9, 0.15)
    near.put(creak(1.6), at("hall", 0.24), -13, 0.2)
    for t, p in ((0.62, -0.45), (0.95, -0.3)):  # hangers with nothing on them
        near.put(clack(0.45), at("hall", t), -27, p)
    wide = SCENES["hall"]["cues"]["wide"]
    near.put(creak(1.15, 200, 310), at("hall", wide + 0.05), -14, 0.25)
    near.put(cloth(0.8, 200, 1300), at("hall", wide + 0.45), -21, 0.05)
    for i in range(7):  # a clock in the hall
        near.put(tock(i % 2 == 0), at("hall", 1.75 + i * 0.86), -25, -0.45)
    near.put(creak(1.05, 230, 300), at("hall", shut), -15, 0.2)
    near.put(latch(False), at("hall", shut + 1.08), -8, 0.12)
    near.put(foot(0.5), at("hall", shut + 1.08), -16, 0.1)
    # across town: her own coat comes out of the dark
    near.put(clack(0.5), at("hall", "own") + 0.25, -23, 0.0)
    near.put(cloth(0.7, 200, 1500), at("hall", "own") + 0.1, -23, 0.0)
    # grown-ups' coats go by, and stop. Behind them there are only hangers
    bed.put(hush(SCENES["sizes"]["seconds"] + 0.4), at("sizes"), -17)
    for i, u in enumerate(np.linspace(0.02, 0.985, 19)):
        t = STOP * (0.5 - math.cos(math.pi * u) / 2) if u > 0.5 else STOP * u
        near.put(clack(rng.uniform(0.7, 1.1)), at("sizes", t + rng.normal(0, 0.03)), -24 + 3 * math.sin(math.pi * u) + rng.uniform(-2, 1), 0.5 - 1.0 * u)
    for i, t in enumerate(np.arange(0.0, STOP - 1.6, 1.7)):
        near.put(slide(2.0, i % 2 == 0), at("sizes", float(t)), -21, 0.2 - 0.3 * (i % 2))
    near.put(cloth(3.4, 200, 1500), at("sizes", 0.6), -21)
    near.put(cloth(2.6, 200, 1500), at("sizes", 3.8), -22)
    near.put(slide(2.0, False), at("sizes", STOP - 1.9), -15, -0.1)
    for i, (t, p) in enumerate([(-0.3, 0.1), (-0.14, 0.3), (0.06, 0.5)]):
        near.put(clack(0.35), at("sizes", STOP + t), -19 - 2 * i, p)
    for t, p in [(0.7, 0.2), (1.5, 0.4), (2.4, 0.1), (3.2, 0.3)]:
        near.put(creak(0.42, 380, 520), at("sizes", STOP + t), -29, p)
    # the tag on its yarn
    for t, g, p in [(0.12, -19, 0.2), (1.4, -24, -0.2), (2.6, -26, 0.1)]:
        near.put(creak(0.5, 300, 420), at("hole", t), g, p)
    near.put(card(0.2), at("hole", 0.06), -15)
    # inside again: a big coat, and the camera goes back, and to the words of its tag. See `drive` in film/stage/rail.ts
    c = SCENES["drive"]["cues"]
    bed.put(hush(SCENES["drive"]["seconds"] + 0.4), at("drive", -0.1), -17)
    near.put(air(1.5, True, 150, 1200), at("drive", c["big"] - 1.35), -18)
    near.put(cloth(1.1, 200, 1400), at("drive", c["big"] - 0.9), -23)
    for t, p in [(c["big"] - 0.2, 0.4), (c["big"] + 0.5, -0.4)]:
        near.put(clack(0.5), at("drive", t), -27, p)
    near.put(air(1.3, False, 150, 1200), at("drive", c["free"] - 1.0), -18)
    for t, d in [(c["free"] + 0.1, 0.55), (c["if"], 0.7), (c["size"], 0.9), (c["bring"], 0.75)]:
        near.put(stroke(d), at("drive", t), -14, 0.0)
    # the page: its name, and what it does in four steps
    c = SCENES["how"]["cues"]
    near.put(air(1.3, False, 160, 1300), at("how", c["back"]), -19)
    near.put(air(0.8, True, 170, 1300), at("how", c["name"] - 0.72), -21, -0.2)
    near.put(stroke(0.5), at("how", c["name"]), -14, -0.35)
    near.put(air(0.8, False, 170, 1300), at("how", c["steps"][0] - 0.5), -21, -0.2)
    for t in c["steps"]:
        near.put(card(0.13), at("how", t - 0.05), -16, -0.35)
    near.put(tap(), at("how", "go"), -11, -0.3)
    near.put(air(0.8, True, 180, 1700), at("how", c["go"] + 0.06), -13)
    near.put(card(0.2), at("rail", 0.15), -17)
    # where we are, or the number of the step, on a tag of its own: down on its yarn, and up again
    for name, (t, long) in SIGNS.items():
        loud = 0 if name in ("rail", "you", "tear", "door") else -4
        near.put(slide(0.22, False), at(name, t), -23 + loud, 0.55)
        near.put(card(0.2), at(name, t + 0.2), -14 + loud, 0.55)
        near.put(slide(0.26), at(name, t + long - 0.4), -27 + loud, 0.55)
    # the rail: a finger on the arrow, a hook, a coat, a bar
    for t, p, g in [(one, 0.35 if i < 2 else -0.35, 0 if i < 2 else -1.5) for i, one in enumerate(SWINGS)]:
        near.put(tap(0.8), at("rail", t - 0.12), -17, p)
        near.put(slide(0.34 if g == 0 else 0.2, p > 0), at("rail", t - 0.10), -17 + g, p)
        near.put(cloth(0.55 if g == 0 else 0.3), at("rail", t - 0.06), -16 + g, 0)
        near.put(clack(1), at("rail", t + (0.25 if g == 0 else 0.12)), -17 + g, -p * 0.4)
    # photos on the same bar: hers, three coats, and she goes by in front of them
    c = SCENES["photos"]["cues"]
    near.put(slide(c["one"] + 0.25, True), at("photos", -0.27), -15, -0.3)
    near.put(clack(0.45), at("photos", c["one"] - 0.05), -19, 0)
    near.put(card(0.16), at("photos", c["one"] + 0.02), -17, 0)
    near.put(slide(0.7, False), at("photos", c["aside"]), -18, -0.35)
    for t, p in zip(c["coats"], (-0.1, 0.15, 0.4)):
        near.put(slide(0.5, False), at("photos", t - 0.5), -17, p)
        near.put(clack(0.45), at("photos", t - 0.04), -19, p)
        near.put(card(0.16), at("photos", t + 0.02), -16, p)
    near.put(slide(1.5), at("photos", c["turns"][0] - 0.5), -16, 0.1)
    for t, p in zip(c["turns"], (-0.15, 0.1, 0.35)):
        near.put(card(0.2), at("photos", t), -14, p)
        near.put(air(0.4, True, 400, 2600), at("photos", t - 0.05), -20, p)
    near.put(air(0.9, True, 160, 1400), at("photos", SCENES["photos"]["seconds"] - 1.1), -19)
    # somebody looks
    c = SCENES["check"]["cues"]
    near.put(stamp(), at("check", c["true"] + 0.17), -11)
    near.put(slide(0.26), at("check", c["true"] + 0.4), -23, 0.3)
    near.put(cloth(0.35), at("check", c["true"] + 0.4), -21, 0.3)
    near.put(stroke(0.4), at("check", c["olive"]), -14, -0.25)
    for t in ("wrong", "colour"):
        near.put(tap(), at("check", c[t] + 0.17), -11, -0.2)
    near.put(slide(0.3, False), at("check", c["colour"] + 0.24), -17, 0.1)
    near.put(cloth(0.35), at("check", c["colour"] + 0.26), -18, 0.2)
    # at home
    c = SCENES["you"]["cues"]
    seen = CUES.get("you", {})
    bed.put(hush(SCENES["you"]["seconds"], 260), at("you"), -21)
    for t in ("see", "pick", "use"):
        near.put(tap(), at("you", t), -13, 0.1)
    for t, d in [(c["days"], 0.5), (c["trains"], 0.95), (c["you4"] + 0.26, 0.5), (c["yes"], 0.45)]:
        near.put(stroke(d), at("you", t), -16, 0.0)
    near.put(tap(1.3), at("you", "agree"), -9, 0.0)
    near.put(slide(0.34), at("you", "agree") + 0.34, -14, -0.1)
    near.put(cloth(0.55), at("you", "agree") + 0.38, -13, -0.1)
    # a paper comes down next to the phone: what is asked for, line by line, and a stitch for every time it asks again
    near.put(slide(0.4, False), at("you", "agree") + 0.45, -18, 0.45)
    near.put(card(0.24), at("you", "agree") + 0.86, -13, 0.4)
    for t in (seen.get("lines") or {}).values():
        near.put(key(), at("you", t), -14, 0.35)
    for t in seen.get("polls") or []:
        near.put(tock(True), at("you", t), -18, 0.35)
    worn = at("you", "worn") + 0.13
    near.put(air(0.7, False, 220, 1500), worn - 0.5, -18, 0.1)
    near.put(cloth(0.7), worn - 0.38, -9, 0.1)
    near.put(clack(0.8), worn + 0.04, -17, 0.1)
    near.put(slide(0.4), worn + 0.1, -21, 0.5)
    # the same picture on paper, and then the two photos next to it
    near.put(card(0.22), at("worn") + 0.02, -13, 0.1)
    near.put(air(1.35, True, 150, 1200), at("worn", "back"), -18)
    for t, p in ((0.55, -0.4), (0.86, 0.0)):
        near.put(card(0.16), at("worn", "back") + t, -18, p)
    # the tag tears
    seen = CUES.get("tear", {})
    near.put(tap(), at("tear", "rip") - 0.37, -13, -0.25)
    near.put(rip(0.9), at("tear", "rip") + 0.15, -7.5, 0.0)
    near.put(card(0.2), at("tear", "rip") + 1.05, -17, 0.1)
    # their phone comes with the word
    near.put(slide(0.4), at("tear", "phone"), -18, 0.45)
    near.put(card(0.12), at("tear", "phone") + 0.45, -20, 0.45)
    # a coat is taken off its hanger
    bed.put(hush(SCENES["door"]["seconds"] + 0.1, 300), at("door"), -15)
    near.put(latch(), at("door", 0.02), -11, 0.15)
    near.put(creak(1.3, 230, 360), at("door", 0.08), -11, 0.25)
    leave = at("door", "leave")
    near.put(cloth(0.55), leave - 0.05, -11, 0.1)
    near.put(clack(0.9), leave + 0.14, -9, 0.15)
    near.put(slide(0.3), leave + 0.10, -16, 0.2)
    near.put(cloth(0.9, 200, 1700), leave + 0.35, -11, 0.45)
    near.put(clack(0.4), leave + 0.62, -21, 0.1)
    # the hole is filled
    there = at("filled", "there")
    comes = at("filled", "from")
    near.put(slide(there - comes, True), comes + 0.05, -14, -0.45)
    near.put(cloth(1.1, 200, 1500), comes + 0.1, -13, -0.25)
    near.put(clack(0.8), there - 0.1, -17, 0)
    near.put(foot(0.7), there - 0.06, -13)  # down in a cardboard frame, softly
    near.put(card(0.2), there - 0.03, -16)
    # the size on the tag, then her old coat, and the page where her mom types it in
    c = SCENES["kids"]["cues"]
    near.put(stroke(0.6), at("kids", c["size"]), -14, 0.0)
    near.put(cloth(0.7, 200, 1500), at("kids", c["hers"]) - 0.02, -15)
    near.put(creak(0.5, 300, 420), at("kids", c["hers"] + 0.35), -27, 0.1)
    for t in c["keys"]:
        near.put(key(), at("kids", t), -11, 0.1)
    near.put(air(0.9, True, 160, 1300), at("kids", c["see"] - 0.1), -21)
    near.put(stroke(1.0), at("kids", c["kids3"] + 0.1), -15, -0.1)
    near.put(tap(), at("kids", "ask"), -11, -0.2)
    near.put(clack(0.45), at("kids", "ask") + 0.3, -18, -0.2)
    # it has come: a coat on that hanger, and how far its sleeves reach
    near.put(cloth(0.55), at("here", -0.05), -14, -0.2)
    near.put(clack(0.9), at("here", 0.03), -14, -0.2)
    near.put(air(1.0, True, 160, 1300), at("here", "fits") - 0.5, -22)
    near.put(glass(79, 0.5, 2.2), at("here", "fits") + 0.3, -19, -0.2)
    near.put(glass(83, 0.5, 2.6), at("here", "fits") + 0.41, -19, -0.15)
    # the gray coat makes room for the yellow one. Along the rail to the last hook, and back. Then a length of yarn for everybody
    # who gets one
    c = SCENES["pool"]["cues"]
    near.put(slide(0.5, False), at("pool", 0.02), -17, -0.1)
    near.put(cloth(0.6), at("pool", 0.12), -15, -0.1)
    near.put(air(1.6, False, 150, 1200), at("pool", c["goes"] - 0.25), -20)
    near.put(cloth(0.6), at("pool", c["goes"] + 0.15), -16, -0.15)
    near.put(slide(c["big"] - c["goes"] - 0.3, False), at("pool", c["goes"] + 0.15), -16, 0.05)
    near.put(clack(0.9), at("pool", c["big"] - 0.14), -14, 0.3)
    near.put(cloth(0.45), at("pool", c["big"] - 0.1), -16, 0.3)
    near.put(slide(1.3, True), at("pool", c["works"] + 0.1), -15, 0.05)
    near.put(cloth(0.7), at("pool", c["works"] + 0.3), -15, 0.15)
    near.put(clack(0.8), at("pool", c["works"] + 1.5), -16, -0.2)
    for t, p in zip(c["plan"], (-0.05, 0.15, 0.35)):
        near.put(stroke(0.5), at("pool", t), -14, p)
    # the other hallway, in the evening: a clock, and the wind is behind the window
    long = SCENES["evening"]["seconds"]
    bed.put(hush(long + 0.3, 300), at("evening", -0.1), -15)
    bed.put(wind(long, 120, 420), at("evening"), -26)
    for i in range(4):
        near.put(tock(i % 2 == 0), at("evening", 0.3 + i * 0.86), -25, -0.4)
    near.put(creak(0.42, 380, 520), at("evening", "bare") - 0.2, -30, 0.1)
    # two lengths, and a picture
    c = SCENES["form"]["cues"]
    for t in c["keys"]:
        near.put(key(), at("form", t), -11, 0.1)
    near.put(air(1.0, True, 170, 1300), at("form", c["look"]), -22)
    near.put(tap(), at("form", "star"), -11, 0.0)
    near.put(card(0.16), at("form", "star") + 0.1, -17, -0.3)
    # a coat goes along the rail to the next hook. The fourth one arrives in the next picture
    for t, p in zip(LANDS, (-0.3, -0.1, 0.1, 0.25)):
        near.put(slide(0.5, False), t - 0.53, -15, p)
        near.put(cloth(0.5), t - 0.5, -14, p)
    for t, p in zip(LANDS[:3], (-0.3, -0.1, 0.1)):
        near.put(clack(1), t, -13, p)
        near.put(foot(0.4), t, -17, p)
    long = SCENES["lands"]["seconds"]
    bed.put(hush(long + 0.2, 300), at("lands", -0.1), -15)
    bed.put(wind(long, 120, 420), at("lands"), -26)
    near.put(clack(1.0), at("lands", 0.01), -9, 0.1)
    near.put(cloth(0.8, 200, 1500), at("lands", 0.0), -12, 0.1)
    near.put(foot(0.6), at("lands", 0.02), -13, 0.1)
    for t, g in ((0.85, -27), (1.7, -30)):
        near.put(creak(0.42, 380, 520), at("lands", t), g, 0.1)
    # the next morning: bare hangers that still move, and boots behind the window. Then a snowball
    bed.put(hush(SCENES["morning"]["seconds"] + 0.1, 420), at("morning", -0.05), -15)
    for t, g, p in ((-0.02, -14, -0.3), (0.16, -17, -0.6), (0.38, -20, 0.2), (0.72, -23, 0.5), (1.3, -26, -0.1)):
        near.put(clack(0.5), at("morning", t), g, p)
    near.put(band(running(3.3, 5.4, 5, -0.7, 0.2).T, hi=620).T, at("morning", 0.1), -2)
    near.put(pane(), at("morning", "hit"), -3, 0.05)
    # outside
    long, land = SCENES["snow"]["seconds"], at("snow", "land")
    w = wind(long + 0.2, 200, 1500)
    k = int(SR * 0.2)
    w[:k] *= np.linspace(0, 1, k)[:, None]
    w[-k:] *= np.linspace(1, 0, k)[:, None]
    bed.put(w, at("snow", -0.05), -19)
    near.put(running(1.9, 5.6, 11, 0.9, -0.4), at("snow", 0.05), -7)
    near.put(running(2.2, 5.1, 17, -0.9, 0.7), at("snow", 1.35), -6)
    near.put(air(0.8, True, 500, 3000), at("snow", 0.05), -22, -0.2)
    near.put(air(0.8, False, 500, 3000), land - 0.8, -18, 0.3)
    near.put(puff(1.1), land - 0.01, -3)
    near.put(running(1.1, 5.8, 23, -0.8, 0.9), at("snow", long - 1.1), -8)
    near.put(air(0.7, True, 500, 3000), at("snow", long - 0.75), -23, -0.2)
    # another winter in the same hallway: yarn that gets longer, and two coats, each on its next hook
    c, long = SCENES["next"]["cues"], SCENES["next"]["seconds"]
    bed.put(hush(long + 0.2, 300), at("next", -0.1), -15)
    bed.put(wind(long, 120, 420), at("next"), -26)
    near.put(creak(0.9, 380, 520), at("next", c["grow"]), -24, 0.0)
    near.put(air(1.5, True, 160, 1300), at("next", c["bigger"] + 0.1), -22, 0.2)
    for what, p in (("bigger", 0.0), ("smaller", 0.35)):
        t = at("next", what)
        less = 3 if what == "smaller" else 0  # somebody is saying "kid" just then
        near.put(slide(0.5, False), t - 0.53, -16 - less, p)
        near.put(cloth(0.5), t - 0.5, -15 - less, p)
        near.put(clack(1), t, -14 - less, p)
        near.put(foot(0.4), t, -18 - less, p)
    # two halves are one tag
    meet = at("end", "meet")
    near.put(creak(0.5, 300, 420), at("end", 0.3), -26, -0.2)
    near.put(slide(1.1, True), meet - 1.1, -20, -0.35)
    near.put(card(0.24), meet - 0.02, -10, -0.35)
    near.put(foot(0.6), meet, -15, -0.3)
    # four coats, each at the end of its yarn
    for t, p in zip(SCENES["end"]["cues"]["kids"], (0.05, 0.2, 0.35, 0.5)):
        near.put(slide(0.3, False), at("end", t) - 0.28, -24, p)
        near.put(clack(0.7), at("end", t), -19, p)
    del far
    return room(near.y, 0.5, 0.12, 5200, 0.006, 9)[:N], bed.y[:N]


def voice():
    lane = np.zeros(N)
    for s in PLAN["scenes"]:
        for line in s["lines"]:
            y, sr = sf.read(str(HERE / "voice" / f"{line['id']}.wav"), dtype="float64")
            y = y if y.ndim == 1 else y.mean(1)
            y = resample_poly(y, SR // math.gcd(SR, sr), sr // math.gcd(SR, sr))
            i = int(round((s["start"] + line["at"]) * SR))
            n = min(len(y), N - i)
            lane[i : i + n] += y[:n]
    lane = band(lane, lo=75)
    lane += band(lane, 2600, 6500, 1) * 0.12  # a little nearer
    return lane


def under(key, depth, attack=0.10, release=0.5, floor=-42):
    """How far everything else goes down while somebody speaks."""
    e = kit.envelope(np.stack([key, key], 1), SR, attack, release)
    return 1 - np.clip(e / db(floor), 0, 1) * (1 - db(-depth))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as pool:  # three at a time
        parts = [pool.submit(one) for one in (voice, compose, effects)]
        speech, (music, stems), (near, bed) = [one.result() for one in parts]
    for name, y in stems.items():
        sf.write(str(OUT / f"part-{name}.wav"), y[:N].astype(np.float32), SR, subtype="PCM_24")
    # The voice sits at one level, everything is measured against it.
    spoken = np.abs(speech) > 0.01
    speech *= db(-19.5) / np.sqrt(np.mean(speech[spoken] ** 2))
    down = under(speech, 11.5)
    # It comes back slowly after a word. Not where the hole fills: there it is all there at once, makes room for the two words
    # that come then, and is half way up again. And not where the fourth coat is on its hook.
    there, last = at("filled", "there"), LANDS[3]
    now, two = np.arange(N) / SR, at("filled", "door2.end")
    down = np.maximum(down, np.interp(now, [there - 0.3, there - 0.02, there + 0.42, there + 0.58, two, two + 0.25, there + 2.1, there + 2.3], [0, 1, 1, 0.32, 0.32, 0.5, 0.5, 0]))
    down = np.maximum(down, np.interp(now, [last - 0.06, last - 0.01, last + 1, last + 2], [0, 1, 1, 0]))
    # And when everything has been said about another winter: the coats still move.
    said, more = at("next", "next1.end"), at("end", "four1")
    down = np.maximum(down, np.interp(now, [said - 0.2, said + 0.1, more - 0.3, more - 0.05], [0, 1, 1, 0]))
    # Louder where nobody speaks and the picture carries it, almost gone where they are told about their photo.
    level = ride(
        [
            (0, 5), (MUSIC - 0.1, 5), (MUSIC, 5), (at("drive", "hole2.end"), 5), (at("drive", "hole3.end") + 0.2, 5.5), (at("how", "how1"), 5), (at("how", "how1.end"), 5), (at("how", "how1.end") + 0.5, 6), (at("rail"), 4.5), (at("rail", "rail1.end"), 5),
            (at("photos"), 4.5), (at("photos", "photos1.end"), 4.5), (at("photos", "photos1.end") + 0.3, 6), (at("check"), 5), (at("you"), 4),
            (at("you", "you3") - 0.2, 1.5), (at("you", "you4.end"), 0.5), (at("you", "agree"), 2), (at("you", "you5.end"), 3), (at("you", "worn"), 4), (at("worn", "you6.end"), 4), (at("worn", "you6.end") + 0.4, 5.5), (at("tear") - 0.2, 5.5), (at("tear") + 0.2, 4), (at("door"), 4), (at("filled", "there") - 0.2, 5),
            (at("filled", "there"), 4), (AGAIN - 0.05, 4), (AGAIN + 0.1, 3.5), (at("evening") - 0.1, 3.5), (at("evening") + 0.1, 4.5), (at("pool", "walk"), 4.5), (last - 0.4, 6), (last, 5.5), (at("morning") - 0.5, 4), (at("morning") + 0.15, -12), (at("morning") + 0.9, -70),
            (ONCE - 0.05, -70), (ONCE, 4.5), (at("next", "next1.end"), 5), (at("end"), 4.5), (at("end", "end1.end"), 4.5), (LONG, 4.5),
        ]
    )
    music = music * (level * down)[:, None] * db(-9.0)
    near = near * (1 - (1 - down) * 0.5)[:, None] * db(3.0)
    bed = bed * (1 - (1 - down) * 0.4)[:, None] * db(5.0)
    # the picture ends, and so does the sound
    close = np.ones(N)
    k = int(SR * 1.1)
    close[-k:] = np.linspace(1, 0, k) ** 1.4
    rest = (music + near + bed) * close[:, None]
    whole = rest + speech[:, None]
    report = {}
    trim = 2.4
    for name, y in (("soundtrack", whole), ("no-voice", rest)):
        for _ in range(3 if name == "soundtrack" else 1):
            z = kit.limiter(y * db(trim), -2.0, SR)
            sf.write(str(OUT / f"{name}.wav"), z.astype(np.float32), SR, subtype="PCM_24")
            m = kit.ebur128(OUT / f"{name}.wav", curve=True)
            if name != "soundtrack" or abs(-16 - m["integrated_lufs"]) < 0.3:
                break
            trim += -16 - m["integrated_lufs"]
        report[name] = {k: v for k, v in m.items() if k != "curve"} | {"trim_db": round(trim, 2)}
        if name == "soundtrack":
            curve = np.array(m["curve"])
    for name, y in {"voice": np.stack([speech, speech], 1), "music": music, "effects": near, "air": bed}.items():
        sf.write(str(OUT / f"stem-{name}.wav"), (y * db(trim)).astype(np.float32), SR, subtype="PCM_24")

    # --- is it what it should be?
    t, v = curve[:, 0], curve[:, 1]
    quiet = lambda a, b: round(float(np.mean(v[(t > a) & (t < b)])), 1)  # noqa: E731
    loud = lambda a, b: round(float(np.max(v[(t > a) & (t < b)])), 1)  # noqa: E731
    apart = (t < there - 0.5) | ((t > there + 2.5) & (t < last - 0.5)) | (t > last + 2.5)
    mus = np.stack([music[:, c] for c in range(2)], 1) + near + bed
    worst = (99, "")
    for s in PLAN["scenes"]:
        for line in s["lines"]:
            a = int((s["start"] + line["at"]) * SR)
            b = a + int(line["seconds"] * SR)
            # Word by word, in steps of a fifth of a second: a pause in which the music plays is no word.
            n = SR // 5
            said = np.array([np.mean(speech[i : i + n] ** 2) for i in range(a, b - n, n)])
            other = np.array([np.mean(mus[i : i + n] ** 2) for i in range(a, b - n, n)])
            there_is = said > said.max() * db(-20) ** 2
            d = 10 * np.log10(said[there_is].mean() / (other[there_is].mean() + 1e-12))
            worst = min(worst, (round(float(d), 1), line["id"]))
    left, right = whole[:, 0], whole[:, 1]
    report["checks"] = {
        "the hole is filled: before, and then (LUFS)": (quiet(there - 3.5, there - 0.6), loud(there, there + 1.4)),
        "the fourth coat: before, and then (LUFS)": (quiet(last - 3.5, last - 0.4), loud(last, last + 1.4)),
        "the next morning, until the snowball, and the snowball (LUFS)": (quiet(at("morning") + 0.6, at("morning", "hit") - 0.45), loud(at("morning", "hit") - 0.2, at("snow") - 0.3)),
        "outside (LUFS)": (quiet(at("snow") + 0.4, ONCE - 0.2), loud(at("snow") + 0.4, ONCE - 0.2)),
        "loudest without the two chords (LUFS)": round(float(np.max(v[apart])), 1),
        "voice over everything else, worst line (dB)": worst,
        "outside the key, worst bar (share, second)": in_key(music),
        "left and right alike": round(float(np.corrcoef(left, right)[0, 1]), 2),
    }
    (OUT / "report.json").write_text(json.dumps(report, indent=1), "utf8")
    print(json.dumps(report, indent=1))
    picture(curve, speech, music, near, bed)


def in_key(music):
    """The share of every bar that lies outside G major: C#, D#, F, G#, A#. A wrong note shows here."""
    mono = music.mean(1)
    found = []
    for start, end in ((MUSIC, at("door")), (at("filled", "there"), at("morning")), (ONCE, LONG - 1)):
        t = start
        while t < end - 0.5:
            x = mono[int(t * SR) : int(min(end, t + BAR) * SR)]
            power = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 18)) ** 2
            f = np.fft.rfftfreq(1 << 18, 1 / SR)
            keep = (f > 75) & (f < 1000)
            note = np.round(69 + 12 * np.log2(f[keep] / 440)).astype(int) % 12
            share = np.bincount(note, power[keep], 12)
            found.append((round(float(share[[1, 3, 5, 8, 10]].sum() / (share.sum() + 1e-12)), 3), round(t, 1)))
            t += BAR
    return max(found)


def picture(curve, speech, music, near, bed):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(5, 1, figsize=(24, 12), sharex=True)
    ax[0].plot(curve[:, 0], curve[:, 1], lw=1)
    ax[0].set_ylim(-50, -8)
    ax[0].set_ylabel("LUFS (M)")
    k = SR // 50
    for a, (name, y) in zip(ax[1:], {"voice": speech, "music": music.mean(1), "effects": near.mean(1), "air": bed.mean(1)}.items()):
        n = len(y) // k
        e = 20 * np.log10(np.sqrt(np.mean(y[: n * k].reshape(n, k) ** 2, 1)) + 1e-6)
        a.fill_between(np.arange(n) / 50, -70, e, lw=0)
        a.set_ylim(-70, -5)
        a.set_ylabel(name)
    for a in ax:
        for s in PLAN["scenes"]:
            a.axvline(s["start"], color="#c33", lw=0.8)
    for s in PLAN["scenes"]:
        ax[0].text(s["start"] + 0.2, -11, s["name"], fontsize=9)
    fig.tight_layout()
    fig.savefig(OUT / "sheet.png", dpi=70)


if __name__ == "__main__":
    main()
