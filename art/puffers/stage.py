"""Blender side of the padded coats. Grew out of ../garments/stage.py: same units, same camera and
the same three lamps, with cloths for puffers and fleece added.

blender -b --factory-startup --python stage.py -- <scene.json> [--spp N] [--scale K] [--views a,b] [--threads N]

1 Blender unit = 10 cm. Renders are saved as linear RGBA EXR; finish.py does the rest.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from power import full_speed  # noqa: E402

full_speed()
A = sys.argv[sys.argv.index("--") + 1:]
SCENE = A[0]


def opt(k, d):
    return type(d)(A[A.index(k) + 1]) if k in A else d


SPP, SCALE, THREADS = opt("--spp", 96), opt("--scale", 1.0), opt("--threads", 0)
VIEWS = opt("--views", "")
OUT = opt("--out", "")
BORDER = opt("--border", "")                 # x0,x1,z0,z1 in cm: draw only this part of the picture
U = 0.1                                     # Blender units per cm
J = json.load(open(SCENE))
D = np.load(os.path.join(os.path.dirname(SCENE), J["data"]), allow_pickle=False)


def srgb(c):
    if isinstance(c, str):
        c = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


# ------------------------------------------------------------------ node helper
class G:
    """tiny wrapper so shader graphs read like arithmetic"""

    def __init__(self, mat):
        self.t = mat.node_tree
        self.n, self.l = self.t.nodes, self.t.links
        self.n.clear()
        self._uv, self._at = {}, {}

    def node(self, kind, **k):
        x = self.n.new(kind)
        for a, b in k.items():
            setattr(x, a, b)
        return x

    def put(self, sock, v):
        if v is None:
            return
        if isinstance(v, bpy.types.NodeSocket):
            self.l.new(v, sock)
        else:
            try:
                sock.default_value = v
            except (TypeError, ValueError):
                sock.default_value = (*v, 1.0) if len(v) == 3 else v[:3]

    def m(self, op, a, b=None, c=None, clamp=False):
        x = self.node("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is not None:
                self.put(x.inputs[i], v)
        return x.outputs[0]

    def add(self, *v):
        r = v[0]
        for q in v[1:]:
            r = self.m("ADD", r, q)
        return r

    def mul(self, *v):
        r = v[0]
        for q in v[1:]:
            r = self.m("MULTIPLY", r, q)
        return r

    def remap(self, v, a, b, c, d, smooth=False):
        x = self.node("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP" if smooth else "LINEAR")
        for i, q in enumerate((v, a, b, c, d)):
            self.put(x.inputs[i], q)
        return x.outputs[0]

    def uv(self, name="cm"):
        if name not in self._uv:
            self._uv[name] = self.node("ShaderNodeUVMap", uv_map=name).outputs[0]
        return self._uv[name]

    def attr(self, name, kind="GEOMETRY"):
        if name not in self._at:
            self._at[name] = self.node("ShaderNodeAttribute", attribute_name=name, attribute_type=kind)
        return self._at[name]

    def xy(self, v):
        x = self.node("ShaderNodeSeparateXYZ")
        self.put(x.inputs[0], v)
        return x.outputs

    def pos(self):
        """object-space position in Blender units"""
        return self.node("ShaderNodeTexCoord").outputs["Object"]

    def scalev(self, v, s, rot=0.0, loc=(0, 0, 0)):
        x = self.node("ShaderNodeMapping")
        self.put(x.inputs["Vector"], v)
        x.inputs["Scale"].default_value = s
        x.inputs["Rotation"].default_value = (0, 0, rot)
        x.inputs["Location"].default_value = loc
        return x.outputs[0]

    def noise(self, v, scale=1.0, detail=2.0, rough=0.5, dist=0.0, dims="2D"):
        x = self.node("ShaderNodeTexNoise", noise_dimensions=dims)
        self.put(x.inputs["Vector"], v)
        x.inputs["Scale"].default_value = scale
        x.inputs["Detail"].default_value = detail
        x.inputs["Roughness"].default_value = rough
        x.inputs["Distortion"].default_value = dist
        return x.outputs[0]

    def voronoi(self, v, scale=1.0, feature="F1", rand=1.0, dims="2D"):
        x = self.node("ShaderNodeTexVoronoi", voronoi_dimensions=dims, feature=feature)
        self.put(x.inputs["Vector"], v)
        x.inputs["Scale"].default_value = scale
        x.inputs["Randomness"].default_value = rand
        return x.outputs

    def img(self, image, uv="tex", ext="EXTEND"):
        x = self.node("ShaderNodeTexImage", image=image, extension=ext, interpolation="Cubic")
        self.put(x.inputs[0], self.uv(uv))
        return x.outputs[0], x.outputs[1]

    def mix(self, f, a, b, mode="MIX"):
        x = self.node("ShaderNodeMix", data_type="RGBA", blend_type=mode)
        x.clamp_factor = True
        self.put(x.inputs[0], f)
        self.put(x.inputs[6], a)
        self.put(x.inputs[7], b)
        return x.outputs[2]

    def tint(self, c, f):
        """colour times scalar"""
        x = self.node("ShaderNodeVectorMath", operation="SCALE")
        self.put(x.inputs[0], c)
        self.put(x.inputs["Scale"], f)
        return x.outputs[0]

    def vmul(self, a, b):
        x = self.node("ShaderNodeVectorMath", operation="MULTIPLY")
        self.put(x.inputs[0], a)
        self.put(x.inputs[1], b)
        return x.outputs[0]

    def rgb(self, c):
        x = self.node("ShaderNodeRGB")
        x.outputs[0].default_value = (*c[:3], 1)
        return x.outputs[0]

    def bump(self, h_cm, strength=1.0, normal=None):
        x = self.node("ShaderNodeBump")
        x.inputs["Strength"].default_value = strength
        x.inputs["Distance"].default_value = U
        self.put(x.inputs["Height"], h_cm)
        self.put(x.inputs["Normal"], normal)
        return x.outputs[0]

    cull = False

    def out(self, s, disp=None):
        o = self.node("ShaderNodeOutputMaterial")
        if self.cull:
            # each cloth layer is only seen from its own side, so where shell and lining touch in a
            # deep pucker neither can peep through the other
            x = self.node("ShaderNodeMixShader")
            self.l.new(self.node("ShaderNodeNewGeometry").outputs["Backfacing"], x.inputs[0])
            self.l.new(s, x.inputs[1])
            self.l.new(self.node("ShaderNodeBsdfTransparent").outputs[0], x.inputs[2])
            s = x.outputs[0]
        self.l.new(s, o.inputs[0])

    def principled(self, **k):
        x = self.node("ShaderNodeBsdfPrincipled")
        for a, v in k.items():
            self.put(x.inputs[a], v)
        return x.outputs[0]


IMG = {}


def image(key):
    if key not in IMG:
        a = D[key].astype(np.float32)       # H,W,4 with row 0 at the bottom
        im = bpy.data.images.new(key, a.shape[1], a.shape[0], alpha=True, float_buffer=True, is_data=True)
        im.alpha_mode = "CHANNEL_PACKED"
        im.pixels.foreach_set(a.ravel())
        im.update()
        IMG[key] = im
    return IMG[key]


def base(g, s, noise_mul):
    """colour x painted detail x cloth variation, plus painted height (cm)"""
    col = g.rgb(srgb(s["color"]))
    h = 0.0
    if s.get("tex"):
        rgb, a = g.img(image(s["tex"]))
        col = g.vmul(col, rgb)
        h = a
    return g.tint(col, noise_mul), h


def cloth(name, s):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    g = G(mat)
    g.cull = bool(s.get("cull"))
    k = s["kind"]
    v = g.uv("cm")
    o = s.get("seed", 0) * 7.3
    v = g.scalev(v, (1, 1, 1), loc=(o, o * 1.7, 0))
    if k == "nylon":
        # plain-weave shell: threads far below a pixel, so mostly a soft satin lobe; small crinkles on top
        rip = s.get("crinkle", 1.0)
        c1 = g.noise(g.scalev(v, (0.80, 0.42, 1)), 1, 1, 0.4, 0.5)             # soft dents where the filling is uneven
        c2 = g.noise(g.scalev(v, (2.1, 1.7, 1)), 1, 2, 0.5, 0.8)               # small crinkles
        thr = g.noise(g.scalev(v, (34, 3.0, 1)), 1, 1, 0.6)
        thr2 = g.noise(g.scalev(v, (3.0, 34, 1)), 1, 1, 0.6)
        big = g.noise(v, 0.16, 2, 0.5)
        f = g.add(1.0, g.mul(g.add(big, -0.5), 0.07), g.mul(g.add(thr, thr2, -1.0), 0.05))
        col, h = base(g, s, f)
        ht = g.add(h, g.mul(c1, 0.085 * rip), g.mul(c2, 0.05 * rip), g.mul(g.add(thr, thr2), 0.0016 * s.get("weave", 1.0)))
        if s.get("wrinkle"):
            # thin cloth over filling: short creases that run across the tubes, stronger in some places than in others
            w1 = g.noise(g.scalev(v, (0.95, 0.26, 1), 0.10), 1, 1, 0.35, 0.35)
            w2 = g.noise(g.scalev(v, (1.9, 0.62, 1), -0.16, (3.1, 1.7, 0)), 1, 1, 0.4, 0.5)
            rd = lambda n: g.remap(g.m("ABSOLUTE", g.add(g.mul(n, 2.0), -1.0)), 0.0, 0.62, 1.0, 0.0, True)
            some = g.remap(g.noise(g.scalev(v, (0.22, 0.30, 1), 0, (9, 4, 0)), 1, 2, 0.5), 0.38, 0.62, 0.35, 1.0, True)
            ht = g.add(ht, g.mul(some, s["wrinkle"], g.add(g.mul(rd(w1), 0.060), g.mul(rd(w2), 0.030))))
        nrm = g.bump(ht)
        light = g.mix(0.55, col, (1, 1, 1, 1))
        r = g.add(s.get("rough", 0.44), g.mul(g.add(c2, -0.5), 0.10))
        g.out(g.principled(**{"Base Color": col, "Roughness": r, "Specular IOR Level": s.get("spec", 0.5), "Diffuse Roughness": 0.3,
                              "Sheen Weight": s.get("sheen", 0.12), "Sheen Roughness": 0.35, "Sheen Tint": light, "Normal": nrm}))
    elif k == "knit":
        # ribbed cuff: ribs run up the piece
        x, y, _ = g.xy(g.uv("cm"))
        rib = g.m("SINE", g.mul(x, 2 * math.pi / s.get("pitch", 0.34)))
        st = g.m("SINE", g.mul(y, 2 * math.pi / 0.16))
        n1 = g.noise(g.scalev(v, (9, 9, 1)), 1, 2, 0.6)
        f = g.add(0.90, g.mul(rib, 0.10), g.mul(st, 0.035), g.mul(g.add(n1, -0.5), 0.2))
        col, h = base(g, s, f)
        nrm = g.bump(g.add(h, g.mul(rib, 0.055), g.mul(st, 0.012), g.mul(n1, 0.02)))
        light = g.mix(0.5, col, (1, 1, 1, 1))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.85, "Specular IOR Level": 0.25, "Sheen Weight": 0.25, "Sheen Roughness": 0.4,
                              "Sheen Tint": light, "Normal": nrm}))
    elif k == "tape":
        # woven zip tape: fine herringbone, dull
        x, y, _ = g.xy(g.uv("cm"))
        w = g.m("SINE", g.add(g.mul(x, 2 * math.pi / 0.10), g.mul(y, 2 * math.pi / 0.13)))
        n1 = g.noise(g.scalev(v, (14, 14, 1)), 1, 2, 0.6)
        col, h = base(g, s, g.add(0.94, g.mul(w, 0.05), g.mul(g.add(n1, -0.5), 0.14)))
        g.out(g.principled(**{"Base Color": col, "Roughness": 0.8, "Specular IOR Level": 0.3, "Sheen Weight": 0.15,
                              "Normal": g.bump(g.add(h, g.mul(w, 0.006), g.mul(n1, 0.010)))}))
    elif k == "satin":
        thr = g.noise(g.scalev(v, (22, 1.2, 1)), 1, 2, 0.6)
        big = g.noise(v, 0.35, 3, 0.55, 0.4)
        col, h = base(g, s, g.add(0.94, g.mul(thr, 0.08), g.mul(g.add(big, -0.5), 0.06)))
        nrm = g.bump(g.add(h, g.mul(big, 0.10), g.mul(thr, 0.002)))
        g.out(g.principled(**{"Base Color": col, "Roughness": s.get("rough", 0.42), "Specular IOR Level": 0.45,
                              "Anisotropic": 0.5, "Sheen Weight": 0.1, "Normal": nrm}))
    elif k == "plastic":
        col, h = base(g, s, 1.0)
        n1 = g.noise(g.pos(), 9.0, 3, 0.5, dims="3D")
        c2 = g.tint(col, g.add(0.9, g.mul(n1, 0.2 * s.get("marble", 0.5))))
        g.out(g.principled(**{"Base Color": c2, "Roughness": s.get("rough", 0.32), "Specular IOR Level": 0.5}))
    elif k == "metal":
        n1 = g.noise(g.pos(), 30.0, 3, 0.6, dims="3D")
        g.out(g.principled(**{"Base Color": srgb(s["color"]), "Metallic": 1.0,
                              "Roughness": g.add(s.get("rough", 0.34), g.mul(g.add(n1, -0.5), 0.12))}))
    elif k == "thread":
        g.out(g.principled(**{"Base Color": srgb(s["color"]), "Roughness": 0.7, "Sheen Weight": 0.2}))
    elif k == "wood":
        # beech hanger: long grain along x, small dark flecks, satin varnish
        p = g.pos()
        gr = g.noise(g.scalev(p, (0.55, 7.0, 7.0)), 1.0, 5, 0.62, 0.35, dims="3D")
        fl = g.noise(g.scalev(p, (4.5, 60.0, 60.0)), 1.0, 2, 0.5, dims="3D")
        c = g.mix(g.remap(gr, 0.30, 0.72, 0, 1), srgb(s["color"]), srgb(s.get("dark", "#a9743f")))
        c = g.tint(c, g.add(0.80, g.mul(fl, 0.40)))
        g.out(g.principled(**{"Base Color": c, "Roughness": 0.36, "Specular IOR Level": 0.5, "Normal": g.bump(g.mul(fl, 0.006))}))
    elif k == "hair":
        import shaders_hair
        shaders_hair.build(g, s, srgb)
    else:
        import shaders_extra
        shaders_extra.build(g, s, base, srgb, U, image)
    return mat


def their_cloth():
    """the material builder of ../garments/stage.py, for the dummy and the wall"""
    p = os.path.abspath(os.path.join(HERE, "..", "garments", "stage.py"))
    src = open(p, encoding="utf-8").read()
    src = src[:src.rindex("\nmain()")]                       # everything but the last line, which renders
    i = src.rfind("\nsys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\ntry:")
    src = src[:i] if i > 0 else src
    sys.path.insert(0, os.path.dirname(p))
    sys.modules.pop("shaders_extra", None)
    ns = {"__name__": "their_stage", "__file__": p}
    exec(compile(src, p, "exec"), ns)
    f = ns["cloth"]
    sys.path.remove(os.path.dirname(p)); sys.modules.pop("shaders_extra", None)          # from here on our own copy counts again

    def go(name, s):
        sys.modules.pop("shaders_extra", None)
        sys.path.insert(0, os.path.dirname(p))
        try:
            return f(name, s)
        finally:
            sys.path.remove(os.path.dirname(p)); sys.modules.pop("shaders_extra", None)
    return go


def mesh_object(o, mats, parent):
    V, T = D[o["v"]].astype(np.float64) * U, D[o["t"]].astype(np.int32)
    me = bpy.data.meshes.new(o["name"])
    me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    k = T.shape[1]
    me.loops.add(T.size); me.loops.foreach_set("vertex_index", T.ravel())
    me.polygons.add(len(T))
    me.polygons.foreach_set("loop_start", np.arange(0, T.size, k, dtype=np.int32))
    for m in o["mats"]:
        me.materials.append(mats[m])
    if o.get("mi"):
        me.polygons.foreach_set("material_index", D[o["mi"]].astype(np.int32))
    for nm in ("cm", "tex"):
        if o.get(nm):
            l = me.uv_layers.new(name=nm)
            l.data.foreach_set("uv", D[o[nm]].astype(np.float32).ravel())
    me.polygons.foreach_set("use_smooth", np.full(len(T), bool(o.get("smooth", True))))
    me.update(calc_edges=True)
    me.validate()
    if o.get("n"):
        me.normals_split_custom_set_from_vertices(D[o["n"]].astype(np.float32))
    ob = bpy.data.objects.new(o["name"], me)
    ob.parent = parent
    bpy.context.collection.objects.link(ob)
    return ob


def curve_object(o, mats, parent):
    """thin fibres / threads: P (n,k,3) cm, radius cm"""
    P = D[o["p"]].astype(np.float32) * U
    n, k = P.shape[:2]
    c = bpy.data.hair_curves.new(o["name"])
    c.add_curves([k] * n)
    c.attributes["position"].data.foreach_set("vector", P.ravel())
    r = c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")
    if o.get("taper") == "both":                    # a stitch: thin where it dives into the cloth
        t = np.sin(np.linspace(0.12, np.pi - 0.12, k)) ** 0.5
    else:
        t = np.linspace(1, o.get("tip", 0.35), k)
    rad = np.tile(t, n) * o["r"] * U
    r.data.foreach_set("value", rad.astype(np.float32))
    if o.get("col"):
        q = c.attributes.new("tint", "FLOAT_COLOR", "CURVE")
        q.data.foreach_set("color", D[o["col"]].astype(np.float32).ravel())
    c.materials.append(mats[o["mats"][0]])
    ob = bpy.data.objects.new(o["name"], c)
    ob.parent = parent
    bpy.context.collection.objects.link(ob)
    return ob


def area(name, loc, size, power, aim, color=(1, 1, 1)):
    from mathutils import Vector
    l = bpy.data.lights.new(name, "AREA")
    l.shape = "RECTANGLE"; l.size, l.size_y = size[0] * U, size[1] * U
    l.energy = power; l.color = color
    ob = bpy.data.objects.new(name, l)
    ob.location = [x * U for x in loc]
    ob.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(ob)
    return ob


def main():
    t0 = time.time()
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = SPP
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.012
    cy.use_denoising = J.get("denoise", True)
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    db = J.get("diffuse_bounces", 4)                # pale fur needs more
    cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = max(8, db + 2), db, 3, max(4, db)
    cy.transparent_max_bounces = 24
    cy.sample_clamp_indirect = 6
    cy.filter_width = 1.35
    sc.render.film_transparent = True
    if THREADS:
        sc.render.threads_mode = "FIXED"
        sc.render.threads = THREADS
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "32"
    sc.view_settings.view_transform = "Raw" if "Raw" in [i.name for i in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items] else "Standard"

    other = their_cloth() if any(s.get("theirs") for s in J["materials"].values()) else None
    mats = {n: (other if s.get("theirs") else cloth)(n, s) for n, s in J["materials"].items()}
    root = bpy.data.objects.new("root", None)
    bpy.context.collection.objects.link(root)
    obs = {}
    for o in J["objects"]:
        obs[o["name"]] = (curve_object if o.get("type") == "curves" else mesh_object)(o, mats, root)
    # ---------------------------------------------------------------- light
    cz = J.get("center_z", -45.0)
    L = J.get("light", {})
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    if L.get("areas"):                       # the other artist's studio: exactly their lamps
        bg = w.node_tree.nodes["Background"]
        bg.inputs[0].default_value = (*L.get("sky", (1, 1, 1)), 1); bg.inputs[1].default_value = L.get("ambient", 0.42)
        for q in L["areas"]:
            area(q["name"], q["loc"], q["size"], q["power"], q["aim"], q.get("color", (1, 1, 1)))
    else:
        g = G(w)
        bg = g.node("ShaderNodeBackground")
        # room light: brighter from above and from the left, dim from below, like a studio with a grey floor
        d = g.xy(g.node("ShaderNodeTexCoord").outputs["Generated"])
        lum = g.add(0.5, g.mul(d[2], 0.5))
        lum = g.add(L.get("floor", 0.55), g.mul(lum, 1 - L.get("floor", 0.55)), g.mul(d[0], -L.get("side", 0.10)))
        g.put(bg.inputs[0], (1, 1, 1, 1))
        g.put(bg.inputs[1], g.mul(lum, L.get("ambient", 0.71)))
        wo = g.node("ShaderNodeOutputWorld")
        g.l.new(bg.outputs[0], wo.inputs[0])
        kp = L.get("key_at", (-205, -190, 165))
        area("key", (kp[0], kp[1], cz + kp[2]), L.get("key_size", (120, 120)), L.get("key", 6930), (0, 0, cz + 5), L.get("key_col", (1.0, 0.985, 0.96)))
        area("fill", (230, -230, cz + 10), (240, 240), L.get("fill", 880), (0, 0, cz))
        area("top", (-20, 60, cz + 260), (220, 120), L.get("top", 880), (0, 0, cz + 20))
    cam = bpy.data.cameras.new("cam"); cam.type = "ORTHO"; cam.clip_end = 1000
    co = bpy.data.objects.new("cam", cam); bpy.context.collection.objects.link(co); sc.camera = co
    co.rotation_euler = (math.pi / 2, 0, 0)
    print("scene ready", round(time.time() - t0, 1), "s", flush=True)
    for v in J["views"]:
        if VIEWS and v["name"] not in VIEWS.split(","):
            continue
        t1 = time.time()
        root.rotation_euler = (0, 0, math.radians(v.get("yaw", 0)))
        root.scale = (v.get("wide", 1), 1, 1)
        x0, x1, z0, z1 = v["box"]
        pp = v["ppcm"] * SCALE
        W, H = int(round((x1 - x0) * pp)), int(round((z1 - z0) * pp))
        sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
        cam.ortho_scale = max(W, H) / pp * U
        co.location = ((x0 + W / pp / 2) * U, -40, (z1 - H / pp / 2) * U)
        for n, ob in obs.items():
            ob.hide_render = n in v.get("hide", []) or ("only" in v and n not in v["only"])
            ob.is_holdout = n in v.get("holdout", [])
            ob.visible_camera = n not in v.get("unseen", [])       # still gives light and shadow
        if BORDER:
            a, b, c, d = (float(q) for q in BORDER.split(","))
            r = sc.render
            r.use_border, r.use_crop_to_border = True, False
            r.border_min_x, r.border_max_x = (a - x0) / (x1 - x0), (b - x0) / (x1 - x0)
            r.border_min_y, r.border_max_y = (c - z0) / (z1 - z0), (d - z0) / (z1 - z0)
        sc.render.filepath = os.path.join(os.path.dirname(SCENE), OUT or v["out"])
        bpy.ops.render.render(write_still=True)
        print("rendered", v["name"], W, "x", H, round(time.time() - t1, 1), "s", flush=True)


if __name__ == "__main__":
    main()
