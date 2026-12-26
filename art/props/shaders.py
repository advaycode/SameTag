"""Materials for the props, built as shader nodes. Runs inside Blender."""
import bpy
import numpy as np


def srgb(c):
    if isinstance(c, str):
        c = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


class G:
    """small wrapper so a shader graph reads like arithmetic"""

    def __init__(self, mat):
        self.t = mat.node_tree
        self.n, self.l = self.t.nodes, self.t.links
        self.n.clear()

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

    def attr(self, name, out="Fac"):
        return self.node("ShaderNodeAttribute", attribute_name=name).outputs[out]

    def vec(self, x, y, z):
        n = self.node("ShaderNodeCombineXYZ")
        for i, v in enumerate((x, y, z)):
            self.put(n.inputs[i], v)
        return n.outputs[0]

    def sep(self, v):
        n = self.node("ShaderNodeSeparateXYZ")
        self.put(n.inputs[0], v)
        return n.outputs

    def scalev(self, v, s, loc=(0, 0, 0), rot=(0, 0, 0)):
        x = self.node("ShaderNodeMapping")
        self.put(x.inputs["Vector"], v)
        x.inputs["Scale"].default_value = s
        x.inputs["Location"].default_value = loc
        x.inputs["Rotation"].default_value = rot
        return x.outputs[0]

    def noise(self, v, scale=1.0, detail=2.0, rough=0.5, dist=0.0, dims="3D"):
        x = self.node("ShaderNodeTexNoise", noise_dimensions=dims)
        self.put(x.inputs["Vector"], v)
        x.inputs["Scale"].default_value = scale
        x.inputs["Detail"].default_value = detail
        x.inputs["Roughness"].default_value = rough
        x.inputs["Distortion"].default_value = dist
        return x.outputs[0]

    def image(self, arr, uv, ext="EXTEND", name="tex"):
        """arr H,W,4 with row 0 at the bottom"""
        a = arr.astype(np.float32)
        im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True, float_buffer=True, is_data=True)
        im.alpha_mode = "CHANNEL_PACKED"
        im.pixels.foreach_set(a.ravel())
        im.update()
        x = self.node("ShaderNodeTexImage", image=im, extension=ext, interpolation="Cubic")
        self.put(x.inputs[0], uv)
        return x.outputs[0], x.outputs[1]

    def mix(self, f, a, b, mode="MIX"):
        x = self.node("ShaderNodeMix", data_type="RGBA", blend_type=mode)
        x.clamp_factor = True
        self.put(x.inputs[0], f)
        self.put(x.inputs[6], a)
        self.put(x.inputs[7], b)
        return x.outputs[2]

    def tint(self, c, f):
        x = self.node("ShaderNodeVectorMath", operation="SCALE")
        self.put(x.inputs[0], c)
        self.put(x.inputs["Scale"], f)
        return x.outputs[0]

    def rgb(self, c):
        x = self.node("ShaderNodeRGB")
        x.outputs[0].default_value = (*c[:3], 1)
        return x.outputs[0]

    def bump(self, h_cm, strength=1.0, normal=None):
        x = self.node("ShaderNodeBump")
        x.inputs["Strength"].default_value = strength
        x.inputs["Distance"].default_value = 1.0
        self.put(x.inputs["Height"], h_cm)
        self.put(x.inputs["Normal"], normal)
        return x.outputs[0]

    def bsdf(self, kind, **k):
        x = self.node(kind)
        for a, v in k.items():
            self.put(x.inputs[a.replace("_", " ")], v)
        return x

    def mixs(self, f, a, b):
        x = self.node("ShaderNodeMixShader")
        self.put(x.inputs[0], f)
        self.l.new(a, x.inputs[1])
        self.l.new(b, x.inputs[2])
        return x.outputs[0]

    def out(self, s):
        o = self.node("ShaderNodeOutputMaterial")
        self.l.new(s, o.inputs[0])


def wool(g, s, path):
    """dyed wool fibre: colour times a per-fibre shade, some light let through"""
    col = g.tint(g.rgb(srgb(s["color"]) if isinstance(s["color"], str) else s["color"]), g.attr("shade"))
    if s.get("hair"):
        x = g.node("ShaderNodeBsdfHairPrincipled")
        x.parametrization = "COLOR"
        g.put(x.inputs["Color"], col)
        x.inputs["Roughness"].default_value = s.get("rough", 0.55)
        x.inputs["Radial Roughness"].default_value = s.get("radial", 0.7)
        x.inputs["Coat"].default_value = 0.0
        x.inputs["IOR"].default_value = 1.55
        x.inputs["Offset"].default_value = 0.035
        g.out(x.outputs[0])
        return
    d = g.bsdf("ShaderNodeBsdfDiffuse", Color=col).outputs[0]
    t = g.bsdf("ShaderNodeBsdfTranslucent", Color=col).outputs[0]
    b = g.mixs(s.get("through", 0.3), d, t)
    gl = g.node("ShaderNodeBsdfAnisotropic") if hasattr(bpy.types, "ShaderNodeBsdfAnisotropic") else g.node("ShaderNodeBsdfGlossy")
    g.put(gl.inputs[0], (1, 1, 1, 1))
    gl.inputs["Roughness"].default_value = 0.5
    g.out(g.mixs(s.get("gloss", 0.03), b, gl.outputs[0]))


def plain(g, s, path):
    x = g.bsdf("ShaderNodeBsdfPrincipled", Base_Color=(*srgb(s["color"]), 1), Roughness=s.get("rough", 0.8))
    x.inputs["Specular IOR Level"].default_value = s.get("spec", 0.2)
    g.out(x.outputs[0])


def wood(g, s, path):
    """painted plank under a thin, tired varnish"""
    D = np.load(path(s["tex"]))
    c, h = D["color"], D["height"]
    uv = g.node("ShaderNodeUVMap", uv_map="uv").outputs[0]
    col, rough = g.image(c, uv, name="wood")
    hh = np.repeat(h[..., None], 4, 2)
    b = g.image(hh, uv, name="grain")[0]
    n = g.bump(g.sep(b)[0], 1.0)
    x = g.bsdf("ShaderNodeBsdfPrincipled", Base_Color=col, Roughness=rough, Normal=n)
    x.inputs["Specular IOR Level"].default_value = 0.30
    x.inputs["Coat Weight"].default_value = s.get("coat", 0.04)
    x.inputs["Coat Roughness"].default_value = 0.34
    x.inputs["Subsurface Weight"].default_value = 0.0
    g.out(x.outputs[0])


def wire(g, s, path):
    """plated steel that has been handled: fine marks run with the wire, the shine is uneven"""
    al, ro = g.attr("along"), g.attr("round")
    a = g.mul(ro, 6.2832)
    v = g.vec(g.mul(al, 0.35), g.mul(g.m("COSINE", a), 1.0), g.mul(g.m("SINE", a), 1.0))
    fine = g.noise(g.scalev(v, (0.8, 14, 14)), 1.0, 4, 0.65)
    blot = g.noise(g.scalev(v, (3.0, 1.2, 1.2)), 1.0, 3, 0.55)
    r = g.add(s.get("rough", 0.23), g.mul(g.add(fine, -0.5), 0.16), g.mul(g.add(blot, -0.5), 0.16))
    col = g.mix(g.remap(blot, 0.35, 0.75, 0, 1), (0.60, 0.59, 0.57, 1), (0.50, 0.485, 0.46, 1))
    n = g.bump(fine, 1.0)
    g.n.active = None
    bump = [q for q in g.n if q.bl_idname == "ShaderNodeBump"][-1]
    bump.inputs["Distance"].default_value = 0.0012
    x = g.bsdf("ShaderNodeBsdfPrincipled", Base_Color=col, Metallic=1.0, Roughness=r, Normal=n)
    g.out(x.outputs[0])


def brushed(g, s, path):
    """stainless steel brushed along its length, from a painted strip that repeats"""
    D = np.load(path(s["tex"]))
    c, h = D["color"], D["height"]
    uv = g.node("ShaderNodeUVMap", uv_map="uv").outputs[0]
    col, rough = g.image(c, uv, ext="REPEAT", name="skin")
    b = g.image(np.repeat(h[..., None], 4, 2), uv, ext="REPEAT", name="skin-height")[0]
    n = g.bump(g.sep(b)[0], 1.0)
    t = g.node("ShaderNodeTangent", direction_type="UV_MAP", uv_map="uv").outputs[0]
    x = g.bsdf("ShaderNodeBsdfPrincipled", Base_Color=col, Metallic=1.0, Roughness=rough, Normal=n, Tangent=t)
    x.inputs["Anisotropic"].default_value = 0.55
    x.inputs["Anisotropic Rotation"].default_value = 0.25
    g.out(x.outputs[0])


def turned(g, s, path):
    """steel turned on a lathe about the x axis: rings of fine marks"""
    p = g.node("ShaderNodeNewGeometry").outputs["Position"]
    q = g.sep(p)
    r = g.m("SQRT", g.add(g.mul(q[1], q[1]), g.mul(q[2], q[2])))
    v = g.vec(g.mul(q[0], 26.0), g.mul(r, 26.0), 0.0)
    fine = g.noise(v, 1.0, 3, 0.7)
    blot = g.noise(p, 1.1, 3, 0.55)
    rough = g.add(s.get("rough", 0.33), g.mul(g.add(fine, -0.5), 0.12), g.mul(g.add(blot, -0.5), 0.12))
    col = g.tint(g.rgb((0.585, 0.572, 0.552)), g.add(0.90, g.mul(fine, 0.16), g.mul(blot, 0.06)))
    g.out(g.bsdf("ShaderNodeBsdfPrincipled", Base_Color=col, Metallic=1.0, Roughness=rough).outputs[0])


def paper(g, s, path):
    d = g.bsdf("ShaderNodeBsdfDiffuse", Color=(*s["color"], 1))
    g.out(d.outputs[0])


KINDS = {"paper": paper, "brushed": brushed, "turned": turned, "wool": wool, "plain": plain, "wood": wood, "wire": wire}


def build(name, s, path):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    KINDS[s["kind"]](G(mat), s, path)
    return mat
