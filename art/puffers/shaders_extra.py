"""More cloth and set materials for stage.py (Blender side)."""
import math

import bpy


def twill(g, v, wl, ang, wob=0.35):
    """soft diagonal lines, wl cm apart, slightly wandering like real yarn; 0..1"""
    n = g.noise(v, 1.6, 2, 0.5)
    sep = g.node("ShaderNodeSeparateXYZ"); g.put(sep.inputs[0], v)
    x, y = sep.outputs[0], sep.outputs[1]
    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    p = g.add(g.mul(x, c), g.mul(y, s))
    p = g.add(g.mul(p, 2 * math.pi / wl), g.mul(g.add(n, -0.5), wob * 6.0))
    return g.add(0.5, g.mul(g.m("SINE", p), 0.5))


def weave(g, v, wx, wy):
    """plain weave: over and under, 0..1"""
    sep = g.node("ShaderNodeSeparateXYZ"); g.put(sep.inputs[0], v)
    a = g.m("SINE", g.mul(sep.outputs[0], 2 * math.pi / wx))
    b = g.m("SINE", g.mul(sep.outputs[1], 2 * math.pi / wy))
    return g.add(0.5, g.mul(a, b, 0.5))


def build(g, s, base, srgb, U, image):
    k = s["kind"]
    o = s.get("seed", 0) * 7.3
    v = g.scalev(g.uv("cm"), (1, 1, 1), loc=(o, o * 1.7, 0))
    P = g.pos()                                                   # 1 unit = 10 cm
    if k == "coatwool":
        # brushed wool: fibres, felted clumps, a faint twill under the nap, and areas brushed another way
        m, nap = s.get("mott", 1.0), s.get("nap", 1.0)
        fib = g.noise(g.scalev(v, (14, 6, 1), 0.35), 1, 3, 0.7)
        clump = g.noise(g.scalev(v, (2.6, 1.5, 1), 0.2), 1, 3, 0.62, 0.7)
        brush = g.noise(g.scalev(v, (0.16, 0.085, 1)), 1, 3, 0.55, 0.8)
        tw = twill(g, v, s.get("twill", 0.26), s.get("twang", 38))
        f = g.add(1.0, g.mul(g.add(fib, -0.5), 0.62 * m), g.mul(g.add(clump, -0.5), 0.26 * m), g.mul(g.add(brush, -0.5), 0.20 * m),
                  g.mul(g.add(tw, -0.5), 0.085 * s.get("weave", 1.0)))
        col, h = base(g, s, f)
        # single fibres a little lighter or darker than the rest
        spk = g.noise(g.scalev(v, (22, 9, 1), -0.5), 1, 2, 0.6)
        col = g.mix(g.mul(g.remap(spk, 0.60, 0.74, 0, 1, True), 0.30 * m), col, g.mix(0.45, col, (1, 0.97, 0.92, 1)))
        hh = g.add(h, g.mul(fib, 0.030 * nap), g.mul(clump, 0.036 * nap), g.mul(tw, 0.0075 * s.get("weave", 1.0)), g.mul(brush, 0.03))
        nrm = g.bump(hh)
        light = g.mix(0.55, col, (1, 1, 1, 1))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.95, "Specular IOR Level": 0.12, "Diffuse Roughness": 0.75,
                              "Sheen Weight": s.get("sheen", 0.30), "Sheen Roughness": 0.45, "Sheen Tint": light, "Normal": nrm}))
    elif k == "linen":
        a = g.noise(g.scalev(v, (7.5, 0.35, 1)), 1, 3, 0.6)       # slubs along both threads
        b = g.noise(g.scalev(v, (0.35, 7.5, 1)), 1, 3, 0.6)
        w = weave(g, v, 0.17, 0.17)
        big = g.noise(v, 0.12, 3, 0.5)
        f = g.add(1.0, g.mul(g.add(a, -0.5), 0.30), g.mul(g.add(b, -0.5), 0.30), g.mul(g.add(w, -0.5), 0.07), g.mul(g.add(big, -0.5), 0.10))
        col, h = base(g, s, f)
        nrm = g.bump(g.add(h, g.mul(a, 0.012), g.mul(b, 0.012), g.mul(w, 0.004)))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.9, "Specular IOR Level": 0.2, "Diffuse Roughness": 0.5,
                              "Sheen Weight": 0.12, "Sheen Roughness": 0.5, "Normal": nrm}))
    elif k == "paint":
        n = g.noise(P, s.get("scale", 5.0), 3, 0.55, dims="3D")
        big = g.noise(P, 0.10, 2, 0.5, dims="3D")
        col = g.tint(g.rgb(srgb(s["color"])), g.add(1.0, g.mul(g.add(big, -0.5), s.get("cloud", 0.02))))
        nrm = g.bump(g.mul(n, s.get("tooth", 0.012)))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.85, "Specular IOR Level": 0.2, "Normal": nrm}))
    elif k == "wood":
        q = g.scalev(P, (3.0, 3.0, 3.0))
        n = g.noise(g.scalev(P, tuple(s.get("grain", (6.0, 6.0, 0.5)))), 1, 4, 0.6, 1.2, dims="3D")
        r = g.noise(g.scalev(P, tuple(x * 5 for x in s.get("grain", (6.0, 6.0, 0.5)))), 1, 2, 0.6, dims="3D")
        f = g.add(0.78, g.mul(n, 0.34), g.mul(r, 0.12))
        col = g.tint(g.rgb(srgb(s["color"])), f)
        g.out(g.principled(**{"Base Color": col, "Roughness": g.add(s.get("rough", 0.38), g.mul(n, 0.10)), "Specular IOR Level": 0.45,
                              "Coat Weight": s.get("coat", 0.25), "Coat Roughness": 0.25, "Normal": g.bump(g.mul(r, 0.006))}))
    elif k == "horn":
        n1 = g.noise(P, s.get("scale", 7.0), 4, 0.6, 1.5, dims="3D")
        c = g.mix(g.remap(n1, 0.35, 0.68, 0, 1, True), srgb(s["color"]), srgb(s.get("color2", s["color"])))
        g.out(g.principled(**{"Base Color": c, "Roughness": s.get("rough", 0.28), "Specular IOR Level": 0.5}))
    elif k == "denim":
        # diagonal twill, slubby warp, worn pale on every raised line (painted in the texture)
        tw = twill(g, v, 0.155, 62, 0.22)
        warp = g.noise(g.scalev(v, (13, 0.55, 1)), 1, 3, 0.6)
        weft = g.noise(g.scalev(v, (0.8, 13, 1)), 1, 2, 0.6)
        big = g.noise(v, 0.16, 3, 0.55)
        f = g.add(1.0, g.mul(g.add(tw, -0.5), 0.34), g.mul(g.add(warp, -0.5), 0.70), g.mul(g.add(weft, -0.5), 0.24), g.mul(g.add(big, -0.5), 0.16))
        col, h = base(g, s, f)
        nrm = g.bump(g.add(h, g.mul(tw, 0.010), g.mul(warp, 0.018)))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.85, "Specular IOR Level": 0.2, "Diffuse Roughness": 0.4,
                              "Sheen Weight": 0.10, "Normal": nrm}))
    elif k == "cotton":
        # tight padded cotton shell: matt, a hint of weave, soft dents, and short straight creases where it has been folded
        rib = twill(g, v, s.get("rib", 0.10), s.get("ribang", 60), 0.15)
        fine = g.noise(g.scalev(v, (11, 7, 1)), 1, 2, 0.6)
        thr = g.add(g.noise(g.scalev(v, (22, 2.2, 1)), 1, 1, 0.6), g.noise(g.scalev(v, (2.2, 22, 1)), 1, 1, 0.6))
        big = g.noise(v, 0.12, 3, 0.55)
        dent = g.noise(g.scalev(v, (0.34, 0.20, 1), 0.2), 1, 1, 0.4, 0.2)
        rd = lambda n: g.remap(g.m("ABSOLUTE", g.add(g.mul(n, 2.0), -1.0)), 0.0, 0.50, 1.0, 0.0, True)
        w1 = g.noise(g.scalev(v, (0.80, 0.17, 1), 0.62), 1, 1, 0.35, 0.15)
        w2 = g.noise(g.scalev(v, (0.72, 0.15, 1), -0.55, (3.1, 1.7, 0)), 1, 1, 0.35, 0.15)
        w3 = g.noise(g.scalev(v, (0.26, 1.10, 1), 0.08, (5.2, 8.3, 0)), 1, 1, 0.35, 0.15)
        in1 = g.remap(g.noise(g.scalev(v, (0.16, 0.13, 1), 0, (9, 4, 0)), 1, 1, 0.5), 0.44, 0.62, 0.0, 1.0, True)
        in2 = g.remap(g.noise(g.scalev(v, (0.13, 0.16, 1), 0, (2, 7, 0)), 1, 1, 0.5), 0.46, 0.64, 0.0, 1.0, True)
        in3 = g.remap(g.noise(g.scalev(v, (0.12, 0.12, 1), 0, (6, 1, 0)), 1, 1, 0.5), 0.50, 0.66, 0.0, 1.0, True)
        cr = g.add(g.mul(rd(w1), in1), g.mul(rd(w2), in2), g.mul(rd(w3), in3, 0.8))
        k = s.get("crumple", 1.0)
        f = g.add(1.0, g.mul(g.add(rib, -0.5), 0.06), g.mul(g.add(fine, -0.5), 0.20), g.mul(g.add(thr, -1.0), 0.10), g.mul(g.add(big, -0.5), 0.14), g.mul(cr, 0.035 * k))
        col, h = base(g, s, f)
        nrm = g.bump(g.add(h, g.mul(rib, 0.003), g.mul(thr, 0.004), g.mul(dent, 0.16 * s.get("crease", 1.0)), g.mul(cr, 0.075 * k)))
        g.out(g.principled(**{"Base Color": col, "Roughness": s.get("rough", 0.68), "Specular IOR Level": s.get("spec", 0.35),
                              "Diffuse Roughness": 0.3, "Sheen Weight": 0.15, "Normal": nrm}))
    elif k == "rubber":
        # a coated raincoat: smooth, softly glossy, small orange-peel waviness
        n1 = g.noise(g.scalev(v, (0.55, 0.40, 1)), 1, 4, 0.55, 0.9)
        n2 = g.noise(v, 5.0, 2, 0.5)
        big = g.noise(v, 0.15, 2, 0.5)
        col, h = base(g, s, g.add(1.0, g.mul(g.add(big, -0.5), 0.06), g.mul(g.add(n2, -0.5), 0.03)))
        nrm = g.bump(g.add(h, g.mul(n1, 0.075 * s.get("crease", 1.0)), g.mul(n2, 0.003)))
        g.out(g.principled(**{"Base Color": col, "Roughness": g.add(s.get("rough", 0.36), g.mul(g.add(n2, -0.5), 0.10)), "Specular IOR Level": 0.5,
                              "Subsurface Weight": 0.05, "Coat Weight": s.get("coat", 0.15), "Coat Roughness": 0.22, "Normal": nrm}))
    elif k == "pile":
        # the skin under real strands (sherpa, fleece)
        n1 = g.noise(v, 2.4, 3, 0.6)
        col, h = base(g, s, g.add(0.80, g.mul(n1, 0.35)))
        g.out(g.principled(**{"Base Color": col, "Roughness": 1.0, "Specular IOR Level": 0.05, "Diffuse Roughness": 1.0, "Sheen Weight": 0.3,
                              "Normal": g.bump(g.mul(n1, 0.18))}))
    elif k == "fibre":
        x = g.node("ShaderNodeAttribute", attribute_name="tint", attribute_type="GEOMETRY")
        c = g.vmul(g.rgb(srgb(s["color"])), x.outputs["Color"]) if s.get("tinted") else g.rgb(srgb(s["color"]))
        d = g.node("ShaderNodeBsdfDiffuse"); g.put(d.inputs[0], c)
        t = g.node("ShaderNodeBsdfTranslucent"); g.put(t.inputs[0], c)
        mx = g.node("ShaderNodeMixShader"); mx.inputs[0].default_value = s.get("through", 0.35)
        g.l.new(d.outputs[0], mx.inputs[1]); g.l.new(t.outputs[0], mx.inputs[2])
        g.out(mx.outputs[0])
    else:
        raise ValueError("unknown material kind " + k)
