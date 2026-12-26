"""A coat in layers, so that somebody can stand in it.

   blender -b --factory-startup --python art/people/layers.py -- <coat> [--spp N] [--threads N] [--scale K]
   blender -b --factory-startup --python art/people/layers.py -- empty

It opens the finished scene of the coat on the dummy (art/garments, art/puffers) and renders it on nothing:

   whole    the coat. The dummy still fills it and gives shade, but the camera does not see it
   front    the same around the neck, but only what hangs in front of the middle of the neck
   wall     only the wall, with the shadow of the coat and of whoever wears it

A head and a neck go between `whole` and `front`. `empty` renders the wall with nobody there, and with
somebody who has no coat on. Camera, lamps, cloth and size are those of the pictures on the dummy.

Whoever wears it is a rough body that the camera never sees: a head, two arms, two legs. It is there for
the shadows: the head shades the collar, and the legs reach down to the edge of the picture.
"""
import json
import os
import runpy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
BUILD = os.path.join(HERE, "build")
PPCM = 13.2
WALL = (-66.0, 66.0, -138.0, 42.0)            # cm; the wall behind the whole picture, a margin included
NECK = (-17.0, 17.0, -52.0, 16.0)             # cm; where a neck, a chin or a shirt can show
CUT = -1.5                                    # cm; the layer in front ends here, towards the camera
UNSEEN = ("dummy", "neckcap", "wall", "floor")
POLE = ("base", "polecollar", "pole")         # somebody with legs needs none
HEMS = {"camel-overcoat": -107, "charcoal-herringbone": -111, "denim-sherpa": -68, "green-plaid": -90, "navy-peacoat": -80, "olive-parka": -89, "rust-puffer": -70, "long-black-puffer": -103}
# (centre, size) of the unseen body in cm: x to the right, y away from the camera, z up from the back of the neck
BODY = [
    ((0, -5.0, 16.0), (9.2, 10.5, 12.0)),     # head and hair
    ((-23.6, -3.0, -38), (4.2, 4.6, 34)), ((23.6, -3.0, -38), (4.2, 4.6, 34)),
    ((-26.6, -6.0, -75), (4.0, 2.6, 9)), ((26.6, -6.0, -75), (4.0, 2.6, 9)),
    ((-9.2, 0.5, -112), (8.2, 8.6, 62)), ((9.2, 0.5, -112), (8.2, 8.6, 62)),
]


def source(gid):
    padded = os.path.join(ART, "puffers", "build", gid)
    if os.path.exists(padded):
        return padded, gid + "_worn.json", os.path.join(ART, "puffers", "stage.py")
    return os.path.join(ART, "garments", "build", gid), "worn.json", os.path.join(ART, "garments", "stage.py")


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    gid, rest = args[0], args[1:]
    folder, name, stage = source("camel-overcoat" if gid == "empty" else gid)
    J = json.load(open(os.path.join(folder, name)))
    J["data"] = os.path.join(folder, J["data"]).replace("\\", "/")
    plain = {o["name"]: o["name"].removeprefix("set_") for o in J["objects"]}
    unseen = [n for n, p in plain.items() if p in UNSEEN]
    pole = [n for n, p in plain.items() if p in POLE]
    wall = [n for n, p in plain.items() if p == "wall"]
    rest_of_it = [n for n in plain if n not in wall]
    view = lambda n, box, pp, **k: dict(name=n, box=[float(v) for v in box], ppcm=pp, out=f"{gid}_{n}.exr", **k)
    if gid == "empty":
        coat = [n for n, p in plain.items() if p not in UNSEEN + POLE]
        J["views"] = [view("nobody", WALL, PPCM / 4, spp=400, hide=[n for n in rest_of_it if plain[n] != "floor"]), view("somebody", WALL, PPCM / 4, spp=400, hide=coat + pole, unseen=[n for n in unseen if n not in wall])]
    else:
        J["views"] = [
            view("wall", WALL, PPCM / 4, spp=400, hide=pole, unseen=rest_of_it),
            view("front", NECK, PPCM, hide=pole, unseen=unseen),
            view("whole", (-39, 39, HEMS[gid] - 3, 15), PPCM, hide=pole, unseen=unseen),
        ]
    os.makedirs(BUILD, exist_ok=True)
    p = os.path.join(BUILD, f"{gid}.json")
    json.dump(J, open(p, "w"))
    sys.argv = [stage, "--", p, *rest]
    sys.path.insert(0, os.path.dirname(stage))
    hook()
    runpy.run_path(stage, run_name="__main__")


def body(name, c, r):
    import bmesh
    import bpy
    from mathutils import Matrix
    me = bpy.data.meshes.new(name)
    b = bmesh.new()
    bmesh.ops.create_uvsphere(b, u_segments=48, v_segments=32, radius=1.0, matrix=Matrix.Diagonal((r[0] * 0.1, r[1] * 0.1, r[2] * 0.1, 1.0)))
    b.to_mesh(me)
    b.free()
    m = bpy.data.materials.get("body") or bpy.data.materials.new("body")
    m.diffuse_color = (0.30, 0.19, 0.13, 1)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.30, 0.19, 0.13, 1)
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    ob.location = [v * 0.1 for v in c]
    ob.visible_camera = False
    bpy.context.collection.objects.link(ob)
    return ob


def hook():
    """Before every picture: put the body in, and let the camera stop at the cut if it is the layer in front."""
    import bpy
    real = bpy.ops
    made = []

    def render(**k):
        out = bpy.context.scene.render.filepath
        if not made:
            made.extend(body(f"body{i}", c, r) for i, (c, r) in enumerate(BODY))
        for i, ob in enumerate(made):
            # Arms that are not where the sleeves are would shade them from outside. On a coat only the head counts.
            ob.hide_render = out.endswith("_nobody.exr") or (i > 0 and out.endswith(("_whole.exr", "_front.exr")))
        # 1 Blender unit = 10 cm; the camera stands at y = -40 and looks along +y
        bpy.context.scene.camera.data.clip_end = 40 + CUT * 0.1 if out.endswith("_front.exr") else 1000
        return real.render.render(**k)

    class Render:
        def __getattr__(self, key):
            return render if key == "render" else getattr(real.render, key)

    class Ops:
        def __getattr__(self, key):
            return Render() if key == "render" else getattr(real, key)

    bpy.ops = Ops()


main()
