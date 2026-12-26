"""The portraits end at the knee. This carries the trousers on, down to the edge of the picture.

   python art/people/legs.py                 -> build/legs-volunteer.npz, build/legs-visitor.npz

Nothing is drawn: every piece of cloth comes from the portrait's own trousers. First the hands beside
them are taken away, and the outer edge gets its line back. Below the knee each leg goes on with cloth
from further up, by turns from the one leg and from the other, fitted between two new edges.
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cut  # noqa: E402
from wear import BUILD, H, LIFT, PP, TOP, X, figure, step  # noqa: E402

TIPS = dict(volunteer=1748, visitor=1412)            # a row of the portrait below the finger tips
HAND = dict(volunteer=3.2, visitor=8.4)              # cm of the leg that a hand hides
HIPS = dict(volunteer=None, visitor=(18.3, 18.0))    # cm from the middle, where a shirt or a hand hides them: measured above the hand
FORK = dict(volunteer=9.0, visitor=3.0)              # cm below the crotch: from here on there is wall between the legs
STRETCH = 1.3                                        # the cloth, lengthways
FADE = 80                                            # rows from one piece of cloth to the next


def row(who, y):
    """a row of the portrait, in the picture"""
    P = cut.PEOPLE[who]
    return int((TOP - ((P["base"] - y) / P["px"] + LIFT)) * PP)


def without_hands(who):
    """the trousers of the portrait: (premultiplied linear colour and cover, first row, row after the last)"""
    c, t = figure(who)
    q = np.dstack([c, t]).astype(np.float32)
    last = row(who, cut.load(who).shape[0]) - 3
    tips = row(who, TIPS[who])
    top = row(who, cut.PEOPLE[who]["hips"]) + 12
    # Where a hand was, the outer side of the leg comes from further down, moved along with the edge.
    edge = lambda y, s: (lambda k: s * np.max(s * X[k]))(np.where(q[y, :, 3] > 0.5)[0])
    old = q.copy()
    low = min(tips + 90, last - 4)
    room = last - 8 - tips
    for n, s in enumerate((-1, 1)):
        a, b = edge(tips + 6, s), edge(low, s)
        slope = (a - b) / (low - tips - 6)
        hip = HIPS[who] and s * HIPS[who][n]
        # Up to the hip it goes on as it comes, or bends to where the hip is known to be.
        line = lambda y: a + slope * (tips - y) if hip is None or y >= tips else hermite((tips - y) / (tips - top), a, slope * (tips - top), hip, 0)
        for y in range(top, tips):
            back = int((tips - y) * 0.7) % (2 * room)                 # down the leg, and up again where it ends
            src = tips + 4 + min(back, 2 * room - back)
            r = np.stack([np.interp(X - line(y) + line(src), X, old[src, :, j]) for j in range(4)], 1)
            k = step(-1.0, 1.0, s * (X - line(y)) + HAND[who])[:, None]
            q[y] = q[y] * (1 - k) + r * k
    q[:top] = 0
    q[last:] = 0
    return q, top, last


def hermite(k, a, da, b, db):
    return (2 * k**3 - 3 * k**2 + 1) * a + (k**3 - 2 * k**2 + k) * da + (-2 * k**3 + 3 * k**2) * b + (k**3 - k**2) * db


def edges_of(q, rows, fork):
    """where each leg begins and ends in every row, as distances from the middle: {side: (inner, outer)}"""
    dark = q[rows][:, :, 3] > 0.5
    out = {s: (np.zeros(len(rows)), np.array([np.max(s * X[d]) for d in dark])) for s in (-1, 1)}
    # The gap between the legs is not in the middle. It is widest at the knee, and followed up from there.
    at = int(np.argmin(np.abs(X)))
    for n in range(len(rows) - 1, -1, -1):
        if rows[n] < fork:
            break
        free = np.where(~dark[n])[0]
        at = int(free[np.argmin(np.abs(free - at))])
        a = b = at
        while not dark[n][a - 1]: a -= 1
        while not dark[n][b + 1]: b += 1
        out[-1][0][n], out[1][0][n] = -X[a], X[b]
        at = (a + b) // 2
    return out


def calm(rows, v, degree):
    """one even line through them that ends exactly where they end"""
    line = np.poly1d(np.polyfit(rows, v, degree))(rows)
    return line + (v[-8:].mean() - line[-1]) * np.exp((rows - rows[-1]) / 60)


def trousers(who):
    q, top, last = without_hands(who)
    fork = row(who, cut.PEOPLE[who]["crotch"]) + int(FORK[who] * PP)
    rows = np.arange(top, last)
    f = fork - top
    raw = edges_of(q, rows, fork)
    inner = {s: np.concatenate([np.full(f, raw[s][0][f:f + 9].mean()), calm(rows[f:], raw[s][0][f:], 2)]) for s in raw}
    outer = {s: calm(rows, raw[s][1], 3) for s in raw}
    if HIPS[who]:                                                  # two lines: one down to the hand, and one from there on
        n = row(who, TIPS[who]) - top
        for i, s in enumerate((-1, 1)):
            low = calm(rows[n:], raw[s][1][n:], 2)
            up = hermite(np.arange(n)[::-1] / n, low[0], (low[0] - low[40]) / 40 * n, HIPS[who][i], 0)
            outer[s] = np.concatenate([up, low])

    def inks(leg, n, x):
        """the colour of a leg in one row. Its own edges are left out: there it is mixed with the wall."""
        a = raw[leg][0][n] + (0.4 if n >= f else 0.0)
        b = min(raw[leg][1][n], outer[leg][n] + 1.0) - 0.45
        k = (leg * X > a) & (leg * X < b) & (q[n + top, :, 3] > 0.9)
        return np.stack([np.interp(leg * np.clip(x, a, b), X[k], q[n + top, k, j] / q[n + top, k, 3]) for j in range(3)], 1), a, b

    # From the hip to the knee: the portrait, with calm edges.
    out = q.copy()
    for s in (-1, 1):
        x = s * X
        for n, y in enumerate(rows):
            i, o = inner[s][n], outer[s][n]
            own = step(0, 45, y - fork)                           # below this the legs are apart
            _, a, b = inks(s, n, x[:1])
            src = np.where(x > o - 4, o - 4 + (x - o + 4) / 4 * (b - o + 4), np.where((x < i + 2) & (n >= f), a + (x - i) / 2 * (i + 2 - a), x))
            c, _, _ = inks(s, n, src)
            cover = np.clip((o - x) * PP + 0.5, 0, 1) * (np.clip((x - i) * PP + 0.5, 0, 1) if n >= f else 1)
            new = np.column_stack([c * cover[:, None], cover])
            near = x > (0 if n < f else min(i, raw[s][0][n]) - 0.6)
            k = np.where(x > o - 4, 1.0, np.where(x < i + 2, own, 0.0))[:, None]
            out[y][near] = (q[y] * (1 - k) + new * k)[near]

    # Each leg laid out flat, from left to right as one looks at it: what the light does, and apart from that the cloth.
    U = 160
    across = np.linspace(0, 1, U)
    flat = {}
    for s in raw:
        sheet = []
        for n in range(fork + 30 - top, last - 5 - top):
            a, b = raw[s][0][n] + 0.4, min(raw[s][1][n], outer[s][n] + 1.0) - 0.45
            v = inks(s, n, a + across * (b - a))[0]
            sheet.append(v if s > 0 else v[::-1])
        sheet = np.array(sheet, np.float32)
        light = cv2.GaussianBlur(sheet, (0, 0), sigmaX=16, sigmaY=40, borderType=cv2.BORDER_REFLECT)
        flat[s] = sheet, np.clip(sheet / light, 0.8, 1.6), cv2.GaussianBlur(sheet.mean(0)[None], (0, 0), sigmaX=5, sigmaY=0.01, borderType=cv2.BORDER_REPLICATE)[0]
    tall = min(len(v[0]) for v in flat.values())
    size = int(tall * STRETCH) - FADE

    def at(sheet, y, u):
        y = float(np.clip(y, 0, tall - 1.001))
        r = sheet[int(y)] * (1 - y % 1) + sheet[int(y) + 1] * (y % 1)
        return np.stack([np.interp(u, across, r[:, j]) for j in range(3)], 1)

    for s in (-1, 1):
        i0, o0 = inner[s][-1], outer[s][-1]
        di, do = ((v[s][-1] - v[s][-60]) / 59 * (H - last) for v in (inner, outer))
        sheet, _, light = flat[s]
        x = s * X
        for y in range(last, H):
            d = y - last
            k = d / (H - last)
            a, b = hermite(k, i0, di, i0 + 0.6, 0.1), hermite(k, o0, do, o0 - 1.0, -0.5)
            m = np.where((x > a - 0.2) & (x < b + 0.2))[0]
            u = np.clip((x[m] - a) / (b - a), 0, 1)
            u = u if s > 0 else 1 - u
            # Right below the knee it is the same cloth on its way back up. Then a piece of the other leg, and so on.
            c = np.zeros((len(m), 3))
            for n in range(9):
                start = n * size
                w = step(start, start + FADE, d) * (1 - step(start + size, start + size + FADE, d))
                if w > 0:
                    c += w * at(flat[-s if n % 2 == 0 else s][1], (d - start) / STRETCH, u)
            c *= np.stack([np.interp(u, across, light[:, j]) for j in range(3)], 1)
            first = 1 - step(2, 2 + FADE, d)
            if first > 0:
                c = c * (1 - first) + first * at(sheet, len(sheet) - 2 - d if len(sheet) == tall else tall - 2 - d, u)
            t = np.clip((x[m] - a) * PP + 0.5, 0, 1) * np.clip((b - x[m]) * PP + 0.5, 0, 1)
            out[y, m] = np.column_stack([np.clip(c * (1 - 0.1 * k), 0, 1) * t[:, None], t])
    return out


if __name__ == "__main__":
    os.makedirs(BUILD, exist_ok=True)
    for who in sys.argv[1:] or cut.PEOPLE:
        np.savez(os.path.join(BUILD, f"legs-{who}.npz"), q=trousers(who).astype(np.float16))
        print("wrote", f"legs-{who}.npz", flush=True)
