"""One entry per garment: how it is cut, filled, coloured and named."""
from __future__ import annotations

SHEET = {
    "sunny-puffer": dict(
        title="Yellow puffer coat", kind="child", folder="small", tall=800,
        cut=dict(zx=1.2),
        color=dict(shell="#F6B922", lining="#9fb0bd", cuff="#EBA916", tape="#E0A010", teeth="#EDB62A", thread="#D99A12", wrinkle=0.42),
        hs=(0.9, 0.5, 0.3, 0.24)),
    "teal-fleece": dict(
        title="Teal fleece coat", kind="child", folder="small", tall=800, room=0.95,                     # room: cm left and right for the curls
        cut=dict(plain=True, hood=False, collar_h=7.2, collar_lines=0, collar_lean=-0.05, W=47.0, L=53.0, S=59.0, shw=18.0, cap=10.0, hem_w=11.2, cuff=0.0,
                 cuff_s=0.88, eu=1.01, ev=1.01, eu_s=1.02, ev_s=1.02, t0=0.75, t0_s=0.75, p0=26.0, bend=0.8e-5, stiff0=2.0, slow=1.6, mass=0.17, vs=0.97, vf=0.97, hem_s=0.93,
                 zx=0.95, band=0.7, open_=5.5, front_drop=0.8, rise=1.2, stuff_s=1.6, pull=9.0, pockets=((11.5, -30.0), (14.6, -42.5), 1.2), seed=4),
        color=dict(cloth="fleece", shell="#35979E", lining="#35979E", trim="#123f4a", tape="#123f4a", teeth="#c9a45c", thread=None, metal="#c8a868"),
        hs=(0.9, 0.5, 0.35)),
    "rust-puffer": dict(
        title="Rust puffer jacket", kind="adult", folder="coats", tall=1000,
        cut=dict(hood=False, collar_h=8.2, collar_lines=1, collar_lean=-0.06, W=61.0, L=69.0, S=88.0, nb=8.8, sn=2.0, shw=22.6, shdrop=4.4, arm_drop=25.0, cap=12.5,
                 hem_w=12.6, fd=7.6, cuff=0.0, cuff_s=0.74, TH=5.6, TH_s=5.6, t0=2.7, t0_s=2.5, p0=34.0, hem_s=0.90, zx=1.15, band=0.8, front_drop=1.6, rise=1.6,
                 open_=12.0, top_line=4.2, pull=9.0, deep=8.2, hanger=20.5, hook_stem=3.2, pockets=((15.0, -43.0), (19.6, -58.0), 1.6), seed=7, arm_deg=22.0,
                 neck_form=(6.6, 6.4, 5.4),
                 form=[(2.5, 5.6, 5.4, 4.4, 0), (-1.5, 7.6, 6.0, 4.8, 0), (-6.5, 17.0, 6.8, 5.2, 0), (-14, 21.6, 7.4, 5.8, 0),
                       (-28, 24.6, 7.8, 6.0, 0), (-50, 25.0, 7.8, 6.2, 0), (-72, 24.6, 7.2, 6.0, 0)]),
        color=dict(shell="#B5561F", lining="#46515c", tape="#33271f", teeth="#4f4036", thread="#96491d", metal="#8d8a86", bind="#8f4418", rough=0.56, sheen=0.10, spec=0.30, wrinkle=0.45),
        hs=(0.9, 0.5, 0.32)),
    "lilac-puffer": dict(
        title="Lilac puffer coat", kind="child", folder="small", tall=800,
        cut=dict(hood=False, collar_h=6.4, collar_lines=1, W=46.0, L=53.0, S=56.0, shw=17.6, cap=10.0, hem_w=10.8, cuff=0.0, cuff_s=0.72, TH=6.0, TH_s=6.0, wave=(1.75, 12.4),
                 t0=2.5, t0_s=2.3, p0=32.0, zx=1.05, band=0.8, open_=7.0, front_drop=1.4, rise=1.6, flare=1.8, hem_s=0.93, top_line=3.6,
                 pockets=((10.6, -31.0), (14.4, -42.0), 1.5), seed=11),
        color=dict(shell="#C3AEDD", lining="#f1e8dc", tape="#a78fc6", teeth="#d9cbe9", thread="#a08bc0", metal="#d3d0d8", bind="#a78fc6", rough=0.42, sheen=0.2, spec=0.5),
        hs=(0.9, 0.5, 0.3)),
    "navy-parka": dict(
        title="Navy parka", kind="child", folder="small", tall=800, bounces=9,
        cut=dict(plain=True, lines=[-36.4, -34.6], hood=True, hood_h=27.0, W=50.0, L=63.0, S=62.0, shw=18.6, cuff=3.0, cuff_s=0.66, eu=1.03, ev=1.02, eu_s=1.05, ev_s=1.03, ls=0.92,
                 t0=1.2, t0_s=1.2, p0=22.0, bend=3.2e-6, stiff0=3.0, slow=1.3, mass=0.15, vs=0.96, vf=1.0, hem_s=0.97, zx=1.0, band=0.8, open_=5.0, front_drop=2.6, rise=1.0,
                 stuff_s=2.5, pull=10.0, pockets=None, seed=5),
        color=dict(cloth="parka", shell="#2C3C5C", lining="#E9DDC8", cuff="#232f49", tape="#232f49", teeth="#8f9298", thread="#46597f", metal="#b9b2a2", fur="#D9C3A0"),
        hs=(0.9, 0.5, 0.34)),
    "long-black-puffer": dict(
        title="Long black puffer", kind="adult", folder="coats", tall=1000,
        cut=dict(hood=True, hood_h=33.0, W=62.0, L=112.6, S=87.0, nb=9.0, sn=2.0, shw=22.4, shdrop=4.4, arm_drop=26.0, cap=12.5, hem_w=13.4, fd=7.8, flare=2.4, cuff=0.0, cuff_s=0.74,
                 TH=8.6, TH_s=8.2, t0=4.0, t0_s=3.4, p0=36.0, hem_s=0.95, zx=1.3, band=1.0, front_drop=1.6, rise=1.6, open_=13.0, top_line=4.6, pull=8.0, deep=9.0,
                 hanger=20.5, hook_stem=3.2, pockets=((15.6, -47.0), (20.4, -64.0), 1.8), seed=9, arm_deg=21.0, hood_r=7.4,
                 hood_at=(((14.4, 3.0), 5.2, 7.4), ((18.8, -0.6), 4.6, 7.4)),
                 form=[(2.5, 5.4, 5.2, 4.2, 0), (-1.5, 7.6, 6.0, 4.8, 0), (-6.5, 17.0, 6.8, 5.2, 0), (-14, 21.6, 7.4, 5.8, 0),
                       (-28, 24.8, 7.8, 6.0, 0), (-60, 25.4, 7.8, 6.2, 0), (-118, 26.6, 7.2, 6.0, 0)]),
        worn=dict(worn_depth=15.0, W=59.0, front_drop=5.0, legs=[(-54, 17.4, 12.0, 10.6, 0), (-66, 20.4, 14.4, 11.6, 0), (-86, 22.2, 16.0, 12.0, 0), (-122, 23.6, 16.8, 12.2, 0)]),
        color=dict(shell="#1b1c20", lining="#3b3d43", tape="#141518", teeth="#26272b", thread="#101114", metal="#8f9196", bind="#121316", rough=0.39, sheen=0.25, spec=0.52),
        hs=(0.9, 0.55, 0.38)),
}


def coat(gid, **over):
    from puffer import Coat
    return Coat(gid, **{**SHEET[gid]["cut"], **over})
