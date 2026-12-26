"""Blender side of the props: load curves and meshes from a job file, light them with the room, render.

blender -b --factory-startup --python bl_render.py -- <job.json> [--threads N] [--spp N] [--scale K]

Job coordinates are centimetres: x right, y up, z towards the viewer. The camera is orthographic
and looks straight along -z, so one pixel is the same size everywhere in the picture.
Everything is saved as linear RGBA EXR. finish.py turns that into the WebP.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np

A = sys.argv[sys.argv.index("--") + 1:]
JOB = A[0]
J = json.load(open(JOB))
HERE = os.path.dirname(os.path.abspath(JOB))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def opt(k, d):
    return type(d)(A[A.index(k) + 1]) if k in A else d


def path(p):
    return p if os.path.isabs(p) else os.path.join(HERE, p)


def bl(P):
    """job axes to Blender axes"""
    P = np.asarray(P, np.float32)
    return np.stack([P[..., 0], -P[..., 2], P[..., 1]], -1)


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def curves(o, mats):
    """npz: P (n,3) all points, count (m,) points per curve, r (n,) radius, tint (m,3) or shade (n,)"""
    D = np.load(path(o["file"]))
    cnt = D["count"].astype(np.int32)
    c = bpy.data.hair_curves.new(o["name"])
    c.add_curves(cnt.tolist())
    c.attributes["position"].data.foreach_set("vector", bl(D["P"]).ravel())
    r = c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")
    r.data.foreach_set("value", D["r"].astype(np.float32))
    if "tint" in D:
        q = c.attributes.new("tint", "FLOAT_COLOR", "CURVE")
        t = D["tint"].astype(np.float32)
        q.data.foreach_set("color", np.c_[t, np.ones(len(t), np.float32)].astype(np.float32).ravel())
    if "shade" in D:
        q = c.attributes.new("shade", "FLOAT", "POINT")
        q.data.foreach_set("value", D["shade"].astype(np.float32))
    c.materials.append(mats[o["material"]])
    ob = bpy.data.objects.new(o["name"], c)
    bpy.context.collection.objects.link(ob)
    return ob


def mesh(o, mats):
    """npz: V (n,3), F (m,k) or (F, size) for mixed faces, uv (loops,2) optional, attributes a_* per vertex"""
    D = np.load(path(o["file"]))
    V, F = bl(D["V"]), D["F"].astype(np.int32)
    me = bpy.data.meshes.new(o["name"])
    me.vertices.add(len(V))
    me.vertices.foreach_set("co", V.ravel())
    if "size" in D:
        size = D["size"].astype(np.int32)
        loops = F.ravel()
    else:
        size = np.full(len(F), F.shape[1], np.int32)
        loops = F.ravel()
    me.loops.add(len(loops))
    me.loops.foreach_set("vertex_index", loops)
    me.polygons.add(len(size))
    me.polygons.foreach_set("loop_start", np.r_[0, np.cumsum(size)[:-1]].astype(np.int32))
    me.materials.append(mats[o["material"]])
    if "uv" in D:
        l = me.uv_layers.new(name="uv")
        l.data.foreach_set("uv", D["uv"].astype(np.float32).ravel())
    for k in D.files:
        if k.startswith("a_"):
            a = D[k].astype(np.float32)
            if a.ndim == 1:
                q = me.attributes.new(k[2:], "FLOAT", "POINT")
                q.data.foreach_set("value", a)
            else:
                q = me.attributes.new(k[2:], "FLOAT_VECTOR", "POINT")
                q.data.foreach_set("vector", a.ravel())
    me.polygons.foreach_set("use_smooth", np.full(len(size), bool(o.get("smooth", True))))
    me.update(calc_edges=True)
    me.validate()
    ob = bpy.data.objects.new(o["name"], me)
    bpy.context.collection.objects.link(ob)
    return ob


def area(l):
    from mathutils import Vector
    d = bpy.data.lights.new(l.get("name", "area"), "AREA")
    d.shape = "RECTANGLE"
    d.size, d.size_y = l["size"]
    d.energy = l["power"]
    d.color = l.get("color", (1, 1, 1))
    ob = bpy.data.objects.new("area", d)
    p, q = bl(l["loc"]), bl(l["aim"])
    ob.location = [float(x) for x in p]
    ob.rotation_euler = Vector([float(x) for x in q - p]).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = False
    bpy.context.collection.objects.link(ob)


def world(sc):
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = next(x for x in n if x.bl_idname == "ShaderNodeBackground")
    bg.inputs[1].default_value = J.get("env_strength", 1.0)
    if J.get("env"):
        a = np.load(path(J["env"])).astype(np.float32)            # H,W,3, row 0 at the bottom
        im = bpy.data.images.new("env", a.shape[1], a.shape[0], alpha=False, float_buffer=True, is_data=True)
        im.pixels.foreach_set(np.dstack([a, np.ones(a.shape[:2], np.float32)]).ravel())
        im.update()
        t = n.new("ShaderNodeTexEnvironment")
        t.image = im
        l.new(t.outputs[0], bg.inputs[0])
        try:
            w.cycles.sampling_method = "MANUAL"
            w.cycles.sample_map_resolution = 1024
        except Exception as e:
            print("env sampling", e)
    else:
        bg.inputs[0].default_value = (*J.get("ambient", (1, 1, 1)), 1)


def main():
    t0 = time.time()
    clear()
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = opt("--spp", J.get("spp", 32))
    cy.use_adaptive_sampling = bool(J.get("adaptive", False))
    cy.adaptive_threshold = J.get("adaptive_threshold", 0.01)
    cy.use_denoising = bool(J.get("denoise", False))
    if cy.use_denoising:
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    b = J.get("bounces", {})
    cy.max_bounces = b.get("max", 8)
    cy.diffuse_bounces = b.get("diffuse", 4)
    cy.glossy_bounces = b.get("glossy", 4)
    cy.transmission_bounces = b.get("transmission", 4)
    cy.transparent_max_bounces = b.get("transparent", 8)
    cy.sample_clamp_indirect = J.get("clamp", 8.0)
    cy.filter_width = J.get("filter", 1.2)
    sc.cycles_curves.shape = J.get("curve_shape", "RIBBONS")
    sc.cycles_curves.subdivisions = J.get("curve_sub", 1)
    sc.render.film_transparent = bool(J.get("transparent", True))
    th = opt("--threads", 0)
    if th:
        sc.render.threads_mode = "FIXED"
        sc.render.threads = th
    s = sc.render.image_settings
    s.file_format, s.color_mode, s.color_depth = "OPEN_EXR", "RGBA", "32"
    sc.view_settings.view_transform = "Raw"

    import shaders
    mats = {k: shaders.build(k, v, path) for k, v in J["materials"].items()}
    for o in J["objects"]:
        ob = {"curves": curves, "mesh": mesh}[o["type"]](o, mats)
        ob.is_holdout = bool(o.get("holdout", False))
        ob.visible_camera = bool(o.get("camera", True))
        if o.get("shadow_only"):
            ob.is_shadow_catcher = True
    world(sc)
    for l in J.get("lights", []):
        area(l)
    c = J["camera"]
    k = opt("--scale", 1.0)
    pp = c["ppcm"] * k
    W, H = int(round((c["x1"] - c["x0"]) * pp)), int(round((c["y1"] - c["y0"]) * pp))
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    cam = bpy.data.cameras.new("cam")
    cam.type, cam.clip_end = "ORTHO", 1000
    cam.ortho_scale = max(W, H) / pp
    co = bpy.data.objects.new("cam", cam)
    bpy.context.collection.objects.link(co)
    sc.camera = co
    # tilt: degrees the viewer looks down from, turning about the middle of the frame
    tilt = math.radians(c.get("tilt", 0.0))
    mid = np.array([(c["x0"] + c["x1"]) / 2, (c["y0"] + c["y1"]) / 2, 0.0])
    d = c.get("dist", 60.0)
    p = bl(mid + d * np.array([0, math.sin(tilt), math.cos(tilt)]))
    co.location = [float(x) for x in p]
    co.rotation_euler = (math.pi / 2 - tilt, 0, 0)
    sc.render.filepath = path(J["out"])
    print("scene ready %.1f s, %d x %d, %d spp" % (time.time() - t0, W, H, cy.samples), flush=True)
    t1 = time.time()
    bpy.ops.render.render(write_still=True)
    print("rendered %.1f s" % (time.time() - t1), flush=True)


main()
