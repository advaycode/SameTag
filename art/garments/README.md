# Tailored coats

Every picture is made here from sewn patterns. No photographs, no downloads, no online tools.

## Make one again

From the project's folder, with Blender 5.3. `8` is how many threads a heavy step may use:

    MAKE=art/garments/make.py
    BL="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
    STAGE=art/garments/stage.py
    B=art/garments/build

    # 1. drape the pattern on the dummy (2 to 5 min)
    python $MAKE drape camel-overcoat 8 0.85 0.7
    # 2a. on the dummy, against the wall
    python $MAKE worn camel-overcoat
    "$BL" -b --factory-startup --python $STAGE -- $B/camel-overcoat/worn.json --spp 44 --scale 1 --views worn --threads 8
    python $MAKE finish camel-overcoat          # -> public/closet/worn/<id>.jpg
    # 2b. on a hanger, cut out
    python $MAKE hung camel-overcoat
    "$BL" -b --factory-startup --python $STAGE -- $B/camel-overcoat/hung.json --spp 48 --scale 1 --views hung --threads 8
    python $MAKE finish-hung camel-overcoat     # -> public/closet/coats|small/<id>.webp

`finish` and `finish-hung` also rewrite the garment's entry in `garments.json`.
The bare dummy comes first: `make.py bare`, then render `build/bare/bare.json` with views `wall,worn`
(`wall.exr` sets the wall colour of all the others, so render it again after any change of light).

## The second dummy

`you.py` puts the same coats on the dummy that stands in for a visitor in the practice closet: a dark
form in a green room, turned a little. It needs the finished scenes of the first dummy, `bare` too.

    python $YOU scene bare camel-overcoat       # YOU=art/garments/you.py -> build/you/<id>.json
    # render each build/you/<id>.json with stage.py like 2a (`bare` with views wall,worn)
    python $YOU finish bare camel-overcoat      # -> public/closet/you/<id>.jpg

Then `npm run practice:build`.

## Where things are

| file | what it holds |
|---|---|
| `coats.py` | patterns of the tailored coats and `SPECS`: one line of measurements per garment (reach, width, length in cm) |
| `jackets.py`, `hoods.py` | closed-front patterns (denim, parka, duffle, raincoat); hoods lying back |
| `drape.py`, `hang.py`, `dummy.py` | cloth solver, how a coat is put on, the dummy |
| `wardrobe.py`, `casual.py`, `casual_looks.py` | cloth, seams, stitching, pockets, buttons: `LOOKS` holds one block per garment |
| `solid.py`, `dress.py` | smoothing, cloth thickness, painted cloth, buttons and patches |
| `studio.py`, `hung.py`, `stage.py` | wall, light, camera, finishing; hanger and cut-out; the Blender side |

Change a pattern number in `SPECS` and the coat has to be draped again; change a colour or a pocket and only step 2 is needed.
The two children's coats were rendered with 64 samples instead of 48.
Children's coats are drawn at 4/3 of their size (`KID` in `coats.py`); `garments.json` gives real centimetres.
