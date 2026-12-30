"""Looks for single pictures that don't belong: far from the one before and the one after, while those two are close to
each other. That is what a flash is. Fast movement isn't: there the one after is even further away.

    python film/flashes.py film/out/SameTag.mp4
"""
import subprocess
import sys

import numpy as np

W, H = 320, 180
FPS = 30


def pictures(path: str) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.float32)


def blocks(d: np.ndarray) -> np.ndarray:
    """The difference in each of 16 by 9 blocks: a flash may be small."""
    return np.abs(d).reshape(-1, 9, 20, 16, 20).mean(axis=(2, 4))


def main(path: str) -> int:
    film = pictures(path)
    step = blocks(film[1:] - film[:-1])
    over = blocks(film[2:] - film[:-2])
    # this one against the one before and the one after, and those two against each other
    away = np.minimum(step[:-1], step[1:])
    odd = away - over
    found = 0
    for i in np.argwhere((odd.max(axis=(1, 2)) > 4) & (away.max(axis=(1, 2)) > 2.5 * over.max(axis=(1, 2)).clip(0.8))).ravel():
        y, x = np.unravel_index(odd[i].argmax(), (9, 16))
        n = i + 1
        print(f"picture {n}, {n / FPS:.3f} s: block {x},{y} differs by {away[i, y, x]:.1f}, the ones around it by {over[i, y, x]:.1f}")
        found += 1
    print(f"{len(film)} pictures, {found} flashes")
    return found


if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1]) else 0)
