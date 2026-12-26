"""Collects meshes, fibres and materials and writes one scene for stage.py."""
from __future__ import annotations

import json
import os

import numpy as np


class Scene:
    def __init__(self, name, folder):
        self.name, self.dir = name, folder
        self.arr, self.objs, self.mats, self.views = {}, [], {}, []
        self.extra = {}

    def put(self, key, a, dtype=np.float32):
        self.arr[key] = np.asarray(a, dtype)
        return key

    def mat(self, name, kind, color, **k):
        if "tex" in k and isinstance(k["tex"], np.ndarray):
            k["tex"] = self.put("img_" + name, k["tex"], np.float16)
        self.mats[name] = dict(kind=kind, color=color, **k)
        return name

    def mesh(self, name, V, T, mats, mi=None, cm=None, tex=None, smooth=True):
        o = dict(name=name, v=self.put(name + "_v", V), t=self.put(name + "_t", T, np.int32),
                 mats=[mats] if isinstance(mats, str) else list(mats), smooth=smooth)
        if mi is not None:
            o["mi"] = self.put(name + "_mi", mi, np.int32)
        if cm is not None:
            o["cm"] = self.put(name + "_cm", np.asarray(cm).reshape(-1, 2))
        if tex is not None:
            o["tex"] = self.put(name + "_tex", np.asarray(tex).reshape(-1, 2))
        self.objs.append(o)
        return o

    def curves(self, name, P, r, mat, tip=0.35, col=None):
        o = dict(type="curves", name=name, p=self.put(name + "_p", P), r=float(r), tip=float(tip), mats=[mat])
        if col is not None:
            o["col"] = self.put(name + "_col", col)
        self.objs.append(o)

    def view(self, name, box, ppcm, out, **k):
        self.views.append(dict(name=name, box=[float(x) for x in box], ppcm=ppcm, out=out, **k))

    def save(self):
        os.makedirs(self.dir, exist_ok=True)
        np.savez(os.path.join(self.dir, self.name + ".npz"), **self.arr)
        p = os.path.join(self.dir, self.name + ".json")
        json.dump(dict(data=self.name + ".npz", objects=self.objs, materials=self.mats, views=self.views, **self.extra),
                  open(p, "w"), indent=1)
        return p


def merge(parts):
    """[(V,T,mi,cm)] -> one mesh"""
    V, T, M, C, off = [], [], [], [], 0
    for v, t, m, c in parts:
        V.append(v); T.append(np.asarray(t) + off); off += len(v)
        M.append(np.broadcast_to(m, len(t)))
        C.append(np.zeros((len(t), np.asarray(t).shape[1], 2)) if c is None else np.asarray(c).reshape(len(t), -1, 2))
    return np.vstack(V), np.vstack(T), np.concatenate(M), np.concatenate(C)
