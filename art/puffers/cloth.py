"""Cloth solver for padded coats. The XPBD kernels started as a copy of ../garments/drape.py;
what is new here is the padding: every quilted piece has a shell and a lining that share their
stitch lines, and a soft filling between the two that pushes until it has reached its loft.

SI units inside (metres, kilograms, seconds).
"""
from __future__ import annotations

import time

import numpy as np
from numba import njit, prange
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import reverse_cuthill_mckee


@njit(cache=True)
def _colour(cons, n):
    m, k = cons.shape
    used = np.zeros(n, np.uint64)
    col = np.empty(m, np.int32)
    for c in range(m):
        u = np.uint64(0)
        for a in range(k):
            u |= used[cons[c, a]]
        j = 0
        while (u >> np.uint64(j)) & np.uint64(1):
            j += 1
        col[c] = j
        b = np.uint64(1) << np.uint64(j)
        for a in range(k):
            used[cons[c, a]] |= b
    return col


def colour_order(cons, n):
    if len(cons) == 0:
        return np.zeros(0, np.int64), np.zeros(1, np.int64)
    col = _colour(cons.astype(np.int64), n)
    key = cons.min(1)
    o = np.lexsort((key, col))
    nc = int(col.max()) + 1
    off = np.zeros(nc + 1, np.int64)
    np.add.at(off, col + 1, 1)
    return o, np.cumsum(off)


@njit(parallel=True, fastmath=True, cache=True)
def _tris(x, w, T, B, ck, cc, off, idt2):
    for c in range(len(off) - 1):
        for k in prange(off[c], off[c + 1]):
            i0, i1, i2 = T[k, 0], T[k, 1], T[k, 2]
            w0, w1, w2 = w[i0], w[i1], w[i2]
            for ax in range(2):
                bx, by = B[k, ax], B[k, 2 + ax]
                fx = (x[i1, 0] - x[i0, 0]) * bx + (x[i2, 0] - x[i0, 0]) * by
                fy = (x[i1, 1] - x[i0, 1]) * bx + (x[i2, 1] - x[i0, 1]) * by
                fz = (x[i1, 2] - x[i0, 2]) * bx + (x[i2, 2] - x[i0, 2]) * by
                l = np.sqrt(fx * fx + fy * fy + fz * fz) + 1e-12
                C = l - 1.0
                b0 = -(bx + by)
                s = w0 * b0 * b0 + w1 * bx * bx + w2 * by * by
                al = (ck[k, ax] if C > 0 else cc[k, ax]) * idt2
                lam = -C / (s + al) / l
                x[i0, 0] += w0 * lam * b0 * fx; x[i0, 1] += w0 * lam * b0 * fy; x[i0, 2] += w0 * lam * b0 * fz
                x[i1, 0] += w1 * lam * bx * fx; x[i1, 1] += w1 * lam * bx * fy; x[i1, 2] += w1 * lam * bx * fz
                x[i2, 0] += w2 * lam * by * fx; x[i2, 1] += w2 * lam * by * fy; x[i2, 2] += w2 * lam * by * fz
            b00, b01, b10, b11 = B[k, 0], B[k, 1], B[k, 2], B[k, 3]
            ax_, ay_, az_ = x[i1, 0] - x[i0, 0], x[i1, 1] - x[i0, 1], x[i1, 2] - x[i0, 2]
            bx_, by_, bz_ = x[i2, 0] - x[i0, 0], x[i2, 1] - x[i0, 1], x[i2, 2] - x[i0, 2]
            ux, uy, uz = ax_ * b00 + bx_ * b10, ay_ * b00 + by_ * b10, az_ * b00 + bz_ * b10
            vx, vy, vz = ax_ * b01 + bx_ * b11, ay_ * b01 + by_ * b11, az_ * b01 + bz_ * b11
            C = ux * vx + uy * vy + uz * vz
            g1x, g1y, g1z = vx * b00 + ux * b01, vy * b00 + uy * b01, vz * b00 + uz * b01
            g2x, g2y, g2z = vx * b10 + ux * b11, vy * b10 + uy * b11, vz * b10 + uz * b11
            g0x, g0y, g0z = -(g1x + g2x), -(g1y + g2y), -(g1z + g2z)
            s = (w0 * (g0x * g0x + g0y * g0y + g0z * g0z) + w1 * (g1x * g1x + g1y * g1y + g1z * g1z)
                 + w2 * (g2x * g2x + g2y * g2y + g2z * g2z))
            lam = -C / (s + ck[k, 2] * idt2 + 1e-30)
            x[i0, 0] += w0 * lam * g0x; x[i0, 1] += w0 * lam * g0y; x[i0, 2] += w0 * lam * g0z
            x[i1, 0] += w1 * lam * g1x; x[i1, 1] += w1 * lam * g1y; x[i1, 2] += w1 * lam * g1z
            x[i2, 0] += w2 * lam * g2x; x[i2, 1] += w2 * lam * g2y; x[i2, 2] += w2 * lam * g2z


@njit(fastmath=True, cache=True)
def _angle(x, a, b, c, d):
    """dihedral at edge c-d, wings a, b. 0 when flat."""
    ex, ey, ez = x[d, 0] - x[c, 0], x[d, 1] - x[c, 1], x[d, 2] - x[c, 2]
    ax, ay, az = x[a, 0] - x[c, 0], x[a, 1] - x[c, 1], x[a, 2] - x[c, 2]
    a2x, a2y, a2z = x[a, 0] - x[d, 0], x[a, 1] - x[d, 1], x[a, 2] - x[d, 2]
    bx, by, bz = x[b, 0] - x[c, 0], x[b, 1] - x[c, 1], x[b, 2] - x[c, 2]
    b2x, b2y, b2z = x[b, 0] - x[d, 0], x[b, 1] - x[d, 1], x[b, 2] - x[d, 2]
    n1x, n1y, n1z = ay * a2z - az * a2y, az * a2x - ax * a2z, ax * a2y - ay * a2x
    n2x, n2y, n2z = b2y * bz - b2z * by, b2z * bx - b2x * bz, b2x * by - b2y * bx
    l = np.sqrt(ex * ex + ey * ey + ez * ez) + 1e-15
    cx, cy, cz = n1y * n2z - n1z * n2y, n1z * n2x - n1x * n2z, n1x * n2y - n1y * n2x
    s = (cx * ex + cy * ey + cz * ez) / l
    co = n1x * n2x + n1y * n2y + n1z * n2z
    return np.arctan2(s, co)


@njit(parallel=True, cache=True)
def angles(x, H):
    out = np.empty(len(H))
    for k in prange(len(H)):
        out[k] = _angle(x, H[k, 0], H[k, 1], H[k, 2], H[k, 3])
    return out


@njit(parallel=True, fastmath=True, cache=True)
def _bend(x, w, H, th0, comp, off, idt2):
    for col in range(len(off) - 1):
        for k in prange(off[col], off[col + 1]):
            a, b, c, d = H[k, 0], H[k, 1], H[k, 2], H[k, 3]
            ex, ey, ez = x[d, 0] - x[c, 0], x[d, 1] - x[c, 1], x[d, 2] - x[c, 2]
            acx, acy, acz = x[a, 0] - x[c, 0], x[a, 1] - x[c, 1], x[a, 2] - x[c, 2]
            adx, ady, adz = x[a, 0] - x[d, 0], x[a, 1] - x[d, 1], x[a, 2] - x[d, 2]
            bcx, bcy, bcz = x[b, 0] - x[c, 0], x[b, 1] - x[c, 1], x[b, 2] - x[c, 2]
            bdx, bdy, bdz = x[b, 0] - x[d, 0], x[b, 1] - x[d, 1], x[b, 2] - x[d, 2]
            n1x, n1y, n1z = acy * adz - acz * ady, acz * adx - acx * adz, acx * ady - acy * adx
            n2x, n2y, n2z = bdy * bcz - bdz * bcy, bdz * bcx - bdx * bcz, bdx * bcy - bdy * bcx
            q1 = n1x * n1x + n1y * n1y + n1z * n1z
            q2 = n2x * n2x + n2y * n2y + n2z * n2z
            l2 = ex * ex + ey * ey + ez * ez
            if q1 < 1e-24 or q2 < 1e-24 or l2 < 1e-14:
                continue
            l = np.sqrt(l2)
            cx, cy, cz = n1y * n2z - n1z * n2y, n1z * n2x - n1x * n2z, n1x * n2y - n1y * n2x
            th = np.arctan2((cx * ex + cy * ey + cz * ez) / l, n1x * n2x + n1y * n2y + n1z * n2z)
            C = th - th0[k]
            if C > np.pi:
                C -= 2 * np.pi
            elif C < -np.pi:
                C += 2 * np.pi
            if C > 0.6:
                C = 0.6
            elif C < -0.6:
                C = -0.6
            f1, f2 = l / q1, l / q2
            uax, uay, uaz = f1 * n1x, f1 * n1y, f1 * n1z
            ubx, uby, ubz = f2 * n2x, f2 * n2y, f2 * n2z
            r1 = (adx * ex + ady * ey + adz * ez) / l / q1
            r2 = (bdx * ex + bdy * ey + bdz * ez) / l / q2
            s1 = (acx * ex + acy * ey + acz * ez) / l / q1
            s2 = (bcx * ex + bcy * ey + bcz * ez) / l / q2
            ucx, ucy, ucz = r1 * n1x + r2 * n2x, r1 * n1y + r2 * n2y, r1 * n1z + r2 * n2z
            udx, udy, udz = -s1 * n1x - s2 * n2x, -s1 * n1y - s2 * n2y, -s1 * n1z - s2 * n2z
            s = (w[a] * (uax * uax + uay * uay + uaz * uaz) + w[b] * (ubx * ubx + uby * uby + ubz * ubz)
                 + w[c] * (ucx * ucx + ucy * ucy + ucz * ucz) + w[d] * (udx * udx + udy * udy + udz * udz))
            lam = C / (s + comp[k] * idt2)
            x[a, 0] += w[a] * lam * uax; x[a, 1] += w[a] * lam * uay; x[a, 2] += w[a] * lam * uaz
            x[b, 0] += w[b] * lam * ubx; x[b, 1] += w[b] * lam * uby; x[b, 2] += w[b] * lam * ubz
            x[c, 0] += w[c] * lam * ucx; x[c, 1] += w[c] * lam * ucy; x[c, 2] += w[c] * lam * ucz
            x[d, 0] += w[d] * lam * udx; x[d, 1] += w[d] * lam * udy; x[d, 2] += w[d] * lam * udz


@njit(parallel=True, fastmath=True, cache=True)
def _dist(x, w, E, L0, comp, off, idt2):
    """threads: rest length L0, both ways"""
    for c in range(len(off) - 1):
        for k in prange(off[c], off[c + 1]):
            i, j = E[k, 0], E[k, 1]
            d0, d1, d2 = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
            l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-12
            s = w[i] + w[j]
            if s == 0:
                continue
            lam = -(l - L0[k]) / (s + comp[k] * idt2) / l
            x[i, 0] += w[i] * lam * d0; x[i, 1] += w[i] * lam * d1; x[i, 2] += w[i] * lam * d2
            x[j, 0] -= w[j] * lam * d0; x[j, 1] -= w[j] * lam * d1; x[j, 2] -= w[j] * lam * d2


@njit(parallel=True, fastmath=True, cache=True)
def _taut(x, w, E, L0, off):
    """long spans of the same thread: may be slack, may not be longer than the thread. Carries the
    pull of a seam along its whole length in one step, which edge by edge would take thousands."""
    for c in range(len(off) - 1):
        for k in prange(off[c], off[c + 1]):
            i, j = E[k, 0], E[k, 1]
            d0, d1, d2 = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
            l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-12
            s = w[i] + w[j]
            if l <= L0[k] or s == 0:
                continue
            lam = -(l - L0[k]) / s / l
            x[i, 0] += w[i] * lam * d0; x[i, 1] += w[i] * lam * d1; x[i, 2] += w[i] * lam * d2
            x[j, 0] -= w[j] * lam * d0; x[j, 1] -= w[j] * lam * d1; x[j, 2] -= w[j] * lam * d2


@njit(parallel=True, fastmath=True, cache=True)
def _colliders(x, p, w, cap, rad, mu, capg, grp):
    """cap rows: ax ay az ra bx by bz rb ysquash 0 0. Tapered capsules. capg: 0 touches everything,
    g > 0 only vertices of group g."""
    for i in prange(len(x)):
        if w[i] == 0.0:
            continue
        for c in range(len(cap)):
            if capg[c] != 0 and capg[c] != grp[i]:
                continue
            sy = cap[c, 8]
            qx, qy, qz = x[i, 0], x[i, 1] * sy, x[i, 2]
            ax, ay, az = cap[c, 0], cap[c, 1] * sy, cap[c, 2]
            dx, dy, dz = cap[c, 4] - ax, cap[c, 5] * sy - ay, cap[c, 6] - az
            dd = dx * dx + dy * dy + dz * dz
            t = 0.0
            if dd > 1e-12:
                t = ((qx - ax) * dx + (qy - ay) * dy + (qz - az) * dz) / dd
                t = min(1.0, max(0.0, t))
            r = cap[c, 3] * (1 - t) + cap[c, 7] * t + rad[i]
            nx, ny, nz = qx - ax - t * dx, qy - ay - t * dy, qz - az - t * dz
            d2 = nx * nx + ny * ny + nz * nz
            if d2 >= r * r or d2 < 1e-14:
                continue
            d = np.sqrt(d2)
            pen = r - d
            nx, ny, nz = nx / d, ny / d * sy, nz / d
            nl = np.sqrt(nx * nx + ny * ny + nz * nz)
            nx, ny, nz = nx / nl, ny / nl, nz / nl
            pen = pen / nl
            x[i, 0] += pen * nx; x[i, 1] += pen * ny; x[i, 2] += pen * nz
            mx, my, mz = x[i, 0] - p[i, 0], x[i, 1] - p[i, 1], x[i, 2] - p[i, 2]
            mn = mx * nx + my * ny + mz * nz
            tx, ty, tz = mx - mn * nx, my - mn * ny, mz - mn * nz
            tl = np.sqrt(tx * tx + ty * ty + tz * tz)
            if tl > 1e-14:
                f = min(1.0, mu * pen / tl)
                x[i, 0] -= f * tx; x[i, 1] -= f * ty; x[i, 2] -= f * tz


@njit(parallel=True, fastmath=True, cache=True)
def _sdf(x, p, w, phi, org, h, rad, mu, off, skip):
    """push cloth out of a voxel distance field (metres). off > 0 shrinks the body (for dressing)."""
    nx, ny, nz = phi.shape
    for i in prange(len(x)):
        if w[i] == 0.0 or skip[i]:
            continue
        gx, gy, gz = (x[i, 0] - org[0]) / h, (x[i, 1] - org[1]) / h, (x[i, 2] - org[2]) / h
        a, b, c = int(np.floor(gx)), int(np.floor(gy)), int(np.floor(gz))
        if a < 0 or b < 0 or c < 0 or a >= nx - 1 or b >= ny - 1 or c >= nz - 1:
            continue
        u, v, t = gx - a, gy - b, gz - c
        p000, p100, p010, p110 = phi[a, b, c], phi[a + 1, b, c], phi[a, b + 1, c], phi[a + 1, b + 1, c]
        p001, p101, p011, p111 = phi[a, b, c + 1], phi[a + 1, b, c + 1], phi[a, b + 1, c + 1], phi[a + 1, b + 1, c + 1]
        d = ((p000 * (1 - u) + p100 * u) * (1 - v) + (p010 * (1 - u) + p110 * u) * v) * (1 - t) \
            + ((p001 * (1 - u) + p101 * u) * (1 - v) + (p011 * (1 - u) + p111 * u) * v) * t
        pen = rad[i] - (d + off)
        if pen <= 0:
            continue
        nxx = ((p100 - p000) * (1 - v) + (p110 - p010) * v) * (1 - t) + ((p101 - p001) * (1 - v) + (p111 - p011) * v) * t
        nyy = ((p010 - p000) * (1 - u) + (p110 - p100) * u) * (1 - t) + ((p011 - p001) * (1 - u) + (p111 - p101) * u) * t
        nzz = ((p001 - p000) * (1 - u) + (p101 - p100) * u) * (1 - v) + ((p011 - p010) * (1 - u) + (p111 - p110) * u) * v
        nl = np.sqrt(nxx * nxx + nyy * nyy + nzz * nzz)
        if nl < 1e-12:
            continue
        nxx /= nl; nyy /= nl; nzz /= nl
        x[i, 0] += pen * nxx; x[i, 1] += pen * nyy; x[i, 2] += pen * nzz
        mx, my, mz = x[i, 0] - p[i, 0], x[i, 1] - p[i, 1], x[i, 2] - p[i, 2]
        mn = mx * nxx + my * nyy + mz * nzz
        tx, ty, tz = mx - mn * nxx, my - mn * nyy, mz - mn * nzz
        tl = np.sqrt(tx * tx + ty * ty + tz * tz)
        if tl > 1e-14:
            f = min(1.0, mu * pen / tl)
            x[i, 0] -= f * tx; x[i, 1] -= f * ty; x[i, 2] -= f * tz


@njit(cache=True)
def _grid(x, cell):
    n = len(x)
    lo = np.array([x[:, 0].min(), x[:, 1].min(), x[:, 2].min()]) - 1e-6
    nx = int((x[:, 0].max() - lo[0]) / cell) + 2
    ny = int((x[:, 1].max() - lo[1]) / cell) + 2
    nz = int((x[:, 2].max() - lo[2]) / cell) + 2
    m = nx * ny * nz
    cid = np.empty(n, np.int64)
    cnt = np.zeros(m + 1, np.int64)
    for i in range(n):
        c = (int((x[i, 0] - lo[0]) / cell) * ny + int((x[i, 1] - lo[1]) / cell)) * nz + int((x[i, 2] - lo[2]) / cell)
        cid[i] = c
        cnt[c + 1] += 1
    for c in range(m):
        cnt[c + 1] += cnt[c]
    pos = cnt.copy()
    order = np.empty(n, np.int32)
    for i in range(n):
        order[pos[cid[i]]] = i
        pos[cid[i]] += 1
    return lo, nx, ny, nz, cnt, order


@njit(parallel=True, fastmath=True, cache=True)
def _neigh(x, rad, margin, rmax, ringoff, ring, NB, NN, uv, pc, ly):
    cell = 2 * rmax + margin
    lo, nx, ny, nz, start, order = _grid(x, cell)
    mx = NB.shape[1]
    over = 0
    for i in prange(len(x)):
        ix, iy, iz = int((x[i, 0] - lo[0]) / cell), int((x[i, 1] - lo[1]) / cell), int((x[i, 2] - lo[2]) / cell)
        k = 0
        for a in range(max(0, ix - 1), min(nx, ix + 2)):
            for b in range(max(0, iy - 1), min(ny, iy + 2)):
                for c in range(max(0, iz - 1), min(nz, iz + 2)):
                    ce = (a * ny + b) * nz + c
                    for q in range(start[ce], start[ce + 1]):
                        j = order[q]
                        if j == i:
                            continue
                        r = rad[i] + rad[j] + margin
                        dx, dy, dz = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
                        if dx * dx + dy * dy + dz * dz > r * r:
                            continue
                        skip = False
                        if pc[i] == pc[j] and pc[i] >= 0:
                            du, dv = uv[i, 0] - uv[j, 0], uv[i, 1] - uv[j, 1]
                            q2 = du * du + dv * dv
                            if ly[i] + ly[j] == 1 and q2 < 0.0012:         # shell over its own lining, 3.5 cm
                                continue
                            if (ly[i] == 2 or ly[j] == 2) and q2 < 0.0003:
                                continue
                        for u in range(ringoff[i], ringoff[i + 1]):
                            if ring[u] == j:
                                skip = True
                                break
                        if skip:
                            continue
                        if k < mx:
                            NB[i, k] = j
                            k += 1
                        else:
                            over += 1
        NN[i] = k
    return over


@njit(parallel=True, fastmath=True, cache=True)
def _selfcol(x, p, w, rad, NB, NN, dx, mu, relax):
    for i in prange(len(x)):
        sx = sy = sz = 0.0
        cn = 0
        wi = w[i]
        if wi > 0:
            for k in range(NN[i]):
                j = NB[i, k]
                ax, ay, az = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
                r = rad[i] + rad[j]
                d2 = ax * ax + ay * ay + az * az
                if d2 >= r * r or d2 < 1e-16:
                    continue
                d = np.sqrt(d2)
                f = wi / (wi + w[j]) * (r - d) / d
                sx += f * ax; sy += f * ay; sz += f * az
                ux = (x[i, 0] - p[i, 0]) - (x[j, 0] - p[j, 0])
                uy = (x[i, 1] - p[i, 1]) - (x[j, 1] - p[j, 1])
                uz = (x[i, 2] - p[i, 2]) - (x[j, 2] - p[j, 2])
                un = (ux * ax + uy * ay + uz * az) / d2
                ux -= un * ax; uy -= un * ay; uz -= un * az
                ut = np.sqrt(ux * ux + uy * uy + uz * uz)
                if ut > 1e-14:
                    g = min(1.0, mu * (r - d) / ut) * wi / (wi + w[j])
                    sx -= g * ux; sy -= g * uy; sz -= g * uz
                cn += 1
        if cn > 0:
            r_ = relax if cn < 2 else relax * 1.6 / (cn + 0.6)
            dx[i, 0], dx[i, 1], dx[i, 2] = sx * r_, sy * r_, sz * r_
        else:
            dx[i, 0] = dx[i, 1] = dx[i, 2] = 0.0
    for i in prange(len(x)):
        x[i, 0] += dx[i, 0]; x[i, 1] += dx[i, 1]; x[i, 2] += dx[i, 2]


@njit(parallel=True, fastmath=True, cache=True)
def _predict(x, p, v, w, acc, dt):
    for i in prange(len(x)):
        for a in range(3):
            p[i, a] = x[i, a]
            if w[i] > 0:
                v[i, a] += acc[i, a] * dt
                x[i, a] += v[i, a] * dt


@njit(parallel=True, fastmath=True, cache=True)
def _update(x, p, v, w, dt, damp, vmax):
    m = 0.0
    f = np.exp(-damp * dt)
    for i in prange(len(x)):
        s = 0.0
        for a in range(3):
            v[i, a] = (x[i, a] - p[i, a]) / dt * f
            s += v[i, a] * v[i, a]
        s = np.sqrt(s)
        if s > vmax:
            for a in range(3):
                v[i, a] *= vmax / s
            s = vmax
        m = max(m, s)
    return m


@njit(parallel=True, fastmath=True, cache=True)
def _pins(x, w, ids, tgt, comp, idt2):
    for k in prange(len(ids)):
        i = ids[k]
        if w[i] == 0:
            continue
        f = w[i] / (w[i] + comp[k] * idt2)
        for a in range(3):
            x[i, a] += f * (tgt[k, a] - x[i, a])


@njit(parallel=True, fastmath=True, cache=True)
def _fill(x, v, w, T, vtoff, vt, mate, p0, t0, sep, pacc, fn, drag, core, cav):
    """Filling: each shell point is pushed away from the lining point it was cut over, less and
    less as the padding nears its loft t0. Stitched points (mate == self) only get their share of
    the pressure on the neighbouring cloth."""
    nt = len(T)
    for k in prange(nt):
        a, b, c = T[k, 0], T[k, 1], T[k, 2]
        e0, e1, e2 = x[b, 0] - x[a, 0], x[b, 1] - x[a, 1], x[b, 2] - x[a, 2]
        f0, f1, f2 = x[c, 0] - x[a, 0], x[c, 1] - x[a, 1], x[c, 2] - x[a, 2]
        s = 0.0
        m = 0
        nx, ny, nz = e1 * f2 - e2 * f1, e2 * f0 - e0 * f2, e0 * f1 - e1 * f0
        nl = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-18
        for i in (a, b, c):
            j = mate[i]
            if j == i:
                continue
            d0, d1, d2 = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
            t = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
            if d0 * nx + d1 * ny + d2 * nz < -0.25 * t * nl:           # the two layers have swapped sides
                t = -t
            q = min(1.0, max(-0.25, 1 - t / t0[i]))
            if t < core:                                               # squashed flat: padding is much stiffer
                q += 9.0 * min(1.0, (core - t) / core) ** 2
            s += p0[i] * q
            m += 1
        if m > 0:
            s /= m
        else:
            s = 0.5 * p0[a]
        if sep[k] == 0:
            s = 0.0
        g = (s + cav[k]) / 6.0
        fn[k, 0], fn[k, 1], fn[k, 2] = g * (e1 * f2 - e2 * f1), g * (e2 * f0 - e0 * f2), g * (e0 * f1 - e1 * f0)
    for i in prange(len(x)):
        a0 = a1 = a2 = 0.0
        for u in range(vtoff[i], vtoff[i + 1]):
            k = vt[u]
            a0 += fn[k, 0]; a1 += fn[k, 1]; a2 += fn[k, 2]
        pacc[i, 0], pacc[i, 1], pacc[i, 2] = a0 * w[i], a1 * w[i], a2 * w[i]
        j = mate[i]
        if j != i and drag > 0:                       # the filling also ties the two layers together a little
            for a in range(3):
                pacc[i, a] -= drag * (v[i, a] - v[j, a])


def hinge_pairs(T, layer, stitched, panel_free):
    """interior edges -> (wing a, wing b, edge c, edge d, tri a, tri b). Only between triangles of the
    same cloth layer, never across a stitch line."""
    n = len(T)
    e = np.vstack([T[:, [1, 2]], T[:, [2, 0]], T[:, [0, 1]]])
    opp = np.concatenate([T[:, 0], T[:, 1], T[:, 2]])
    tri = np.tile(np.arange(n), 3)
    key = np.sort(e, 1)
    L = layer[tri]
    o = np.lexsort((L, key[:, 1], key[:, 0]))
    ks, Ls = key[o], L[o]
    same = (ks[1:] == ks[:-1]).all(1) & (Ls[1:] == Ls[:-1])
    i = np.nonzero(same)[0]
    a, b = o[i], o[i + 1]
    H = np.stack([opp[a], opp[b], e[a, 0], e[a, 1], tri[a], tri[b]], 1)
    cross = stitched[H[:, 2]] & stitched[H[:, 3]] & (layer[H[:, 4]] != 2)      # a single layer (zip tape) stays stiff
    # opposite winding is needed for a proper hinge
    ok = (e[a, 0] == e[b, 1]) & (e[a, 1] == e[b, 0])
    return H[ok], cross[ok]


def rest_edge(rest, T, H):
    tri = H[:, 4]
    c, d = H[:, 2], H[:, 3]
    t = T[tri]
    ic = (t == c[:, None]).argmax(1)
    id_ = (t == d[:, None]).argmax(1)
    r = rest[tri]
    k = np.arange(len(H))
    return r[k, id_] - r[k, ic]


class Sim:
    """T (nt,3) welded; rest (nt,3,2) m; x0 m; per-triangle: density kg/m2, k (nt,3) N/m, bend N m."""

    def __init__(self, T, rest, x0, density, k, bend, layer, stitched, mate, sep, rad, compress=0.3,
                 seam_bend=0.0, threads=None, order=None):
        import numba

        if threads:
            numba.set_num_threads(threads)
        n = len(x0)
        T = np.asarray(T, np.int64)
        A = coo_matrix((np.ones(3 * len(T)), (np.concatenate([T[:, 0], T[:, 1], T[:, 2]]),
                                               np.concatenate([T[:, 1], T[:, 2], T[:, 0]]))), (n, n)).tocsr()
        perm = np.asarray(reverse_cuthill_mckee((A + A.T).tocsr(), True)) if order is None else order
        self.perm = perm                         # new -> old
        self.iperm = np.empty(n, np.int64)
        self.iperm[perm] = np.arange(n)          # old -> new
        T = self.iperm[T]
        self.n = n
        self.x = np.ascontiguousarray(x0[perm], np.float64)
        self.v = np.zeros((n, 3))
        self.p = self.x.copy()
        nt = len(T)
        d1, d2 = rest[:, 1] - rest[:, 0], rest[:, 2] - rest[:, 0]
        det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
        area = 0.5 * np.abs(det)
        B = np.stack([d2[:, 1] / det, -d2[:, 0] / det, -d1[:, 1] / det, d1[:, 0] / det], 1)
        self.area = area
        m = np.zeros(n)
        for a in range(3):
            np.add.at(m, T[:, a], area * density / 3)
        self.m = np.maximum(m, 1e-9)
        self.w = 1.0 / self.m
        o, self.toff = colour_order(T, n)
        self.T, self.B = T[o].astype(np.int32), B[o]
        self.ck = (1.0 / (area[:, None] * k))[o]
        self.cc = self.ck / compress
        self.sep = np.asarray(sep, np.int32)[o]
        self.torder = o
        st = np.asarray(stitched, bool)[perm]
        H, cross = hinge_pairs(T, layer, st, None)
        L = np.linalg.norm(rest_edge(rest, T, H), axis=1)
        Ae = area[H[:, 4]] + area[H[:, 5]]
        ke = 2 * L * L / Ae * 0.5 * (bend[H[:, 4]] + bend[H[:, 5]])
        ke = np.where(cross, ke * seam_bend, ke)
        keep = ke > 0
        H, ke = H[keep], ke[keep]
        o2, self.hoff = colour_order(H[:, :4], n)
        self.H = H[o2, :4].astype(np.int32)
        self.Htri = H[o2, 4:]
        self.th0 = np.zeros(len(H))
        self.hcomp = 1.0 / ke[o2]
        self.rad = np.broadcast_to(np.asarray(rad, float), n).copy()[perm]
        self.acc = np.tile([0, 0, -9.81], (n, 1)).astype(float)
        self.cap = np.zeros((0, 11))
        self.capg = np.zeros(0, np.int64)
        self.grp = np.zeros(n, np.int64)
        self.mate = self.iperm[np.asarray(mate)][perm].astype(np.int64)
        G = ((A + A.T) > 0).astype(np.int32)
        G = G[perm][:, perm].tocsr()
        G2 = ((G @ G + G) > 0).tocsr()
        self.ringoff, self.ring = G2.indptr.astype(np.int64), G2.indices.astype(np.int32)
        self.uv, self.pc, self.ly = np.zeros((n, 2)), np.full(n, -1, np.int64), np.full(n, 2, np.int64)
        self.NB = np.zeros((n, 48), np.int32)
        self.NN = np.zeros(n, np.int32)
        self.dx = np.zeros((n, 3))
        self.pin_ids = np.zeros(0, np.int64)
        self.pin_tgt = np.zeros((0, 3))
        self.pin_c = np.zeros(0)
        self.thr = None
        self.lng = None
        vt = np.argsort(self.T.ravel(), kind="stable") // 3
        self.vt = vt.astype(np.int64)
        self.vtoff = np.concatenate([[0], np.cumsum(np.bincount(self.T.ravel(), minlength=n))]).astype(np.int64)
        self.p0 = np.zeros(n)
        self.t0 = np.full(n, 0.03)
        self.fn = np.zeros((nt, 3))
        self.core = 0.007
        self.cav = np.zeros(nt)                    # Pa along each triangle's own normal: tissue paper inside the coat
        self.pacc = np.zeros((n, 3))
        self.sdfs = []
        self.sdf_off = 0.0
        self.t = 0.0

    def add_sdf(self, phi, org, h, mu=0.4, skip=None):
        sk = np.zeros(self.n, np.bool_) if skip is None else np.asarray(skip, bool)[self.perm]
        self.sdfs.append((np.ascontiguousarray(phi, np.float64), np.asarray(org, float), float(h), float(mu), sk))

    def pin(self, ids, tgt, comp=0.0):
        ids = self.iperm[np.asarray(ids)]
        self.pin_ids = np.concatenate([self.pin_ids, ids])
        self.pin_tgt = np.vstack([self.pin_tgt, tgt])
        self.pin_c = np.concatenate([self.pin_c, np.broadcast_to(np.asarray(comp, float), len(ids))])

    def unpin(self):
        self.pin_ids, self.pin_tgt, self.pin_c = np.zeros(0, np.int64), np.zeros((0, 3)), np.zeros(0)

    def threads_(self, E, L0, comp):
        E = self.iperm[np.asarray(E)]
        o, off = colour_order(E, self.n)
        self.thr = (E[o].astype(np.int64), np.asarray(L0, float)[o], np.broadcast_to(np.asarray(comp, float), len(E)).copy()[o], off)

    def spans(self, E, L0):
        E = self.iperm[np.asarray(E)]
        o, off = colour_order(E, self.n)
        self.lng = (E[o].astype(np.int64), np.asarray(L0, float)[o], off)

    def set_cavity(self, val):
        self.cav = np.asarray(val, float)[self.torder]

    def set_vertex(self, name, val):
        getattr(self, name)[:] = np.asarray(val)[self.perm]

    def pos(self):
        out = np.empty_like(self.x)
        out[self.perm] = self.x
        return out

    def run(self, seconds, dt=1 / 4000, damp=4.0, vmax=3.0, selfcol=True, mu=0.5, mus=0.3, relax=0.6,
            margin=0.002, fill=1.0, cavity=1.0, drag=0.0, log=None, hook=None, every=2):
        n = int(round(seconds / dt))
        idt2 = 1 / dt / dt
        moved = 1e9
        t0 = time.time()
        nb = 0
        fillon = self.p0.max() > 0 and fill > 0
        for s in range(n):
            if hook is not None:
                hook(self, s * dt)
            acc = self.acc
            if fillon:
                if s % every == 0:
                    _fill(self.x, self.v, self.w, self.T, self.vtoff, self.vt, self.mate, self.p0 * fill, self.t0,
                          self.sep, self.pacc, self.fn, drag, self.core, self.cav * cavity)
                acc = acc + self.pacc
            _predict(self.x, self.p, self.v, self.w, acc, dt)
            _tris(self.x, self.w, self.T, self.B, self.ck, self.cc, self.toff, idt2)
            if self.lng is not None:
                _taut(self.x, self.w, *self.lng)
            if self.thr is not None:
                _dist(self.x, self.w, *self.thr, idt2)
            _bend(self.x, self.w, self.H, self.th0, self.hcomp, self.hoff, idt2)
            if len(self.pin_ids):
                _pins(self.x, self.w, self.pin_ids, self.pin_tgt, self.pin_c, idt2)
            if selfcol:
                if moved > margin * 0.45:
                    self.over = _neigh(self.x, self.rad, margin, float(self.rad.max()), self.ringoff, self.ring, self.NB, self.NN, self.uv, self.pc, self.ly)
                    moved = 0.0
                    nb += 1
                _selfcol(self.x, self.p, self.w, self.rad, self.NB, self.NN, self.dx, mus, relax)
            if len(self.cap):
                if len(self.capg) != len(self.cap):
                    self.capg = np.zeros(len(self.cap), np.int64)
                _colliders(self.x, self.p, self.w, self.cap, self.rad, mu, self.capg, self.grp)
            for phi, org, hh, mu_, skip in self.sdfs:
                _sdf(self.x, self.p, self.w, phi, org, hh, self.rad, mu_, self.sdf_off, skip)
            vm = _update(self.x, self.p, self.v, self.w, dt, damp, vmax)
            moved += vm * dt
            self.t += dt
            if log and (s + 1) % log == 0:
                ke = float(np.sqrt((self.v ** 2).sum(1).mean()))
                print(f"  t={self.t:.2f}s vrms={ke:.4f} vmax={vm:.2f} rebuilds={nb} over={self.over} wall={time.time()-t0:.1f}s", flush=True)
        return self.pos()

    def strain(self):
        x, T, B = self.x, self.T, self.B
        d1, d2 = x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]
        fu = d1 * B[:, :1] + d2 * B[:, 2:3]
        fv = d1 * B[:, 1:2] + d2 * B[:, 3:4]
        return np.linalg.norm(fu, axis=1) - 1, np.linalg.norm(fv, axis=1) - 1
