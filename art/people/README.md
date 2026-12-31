# The people

Two adults who do not exist. One is the volunteer of the practice closet, the other stands in there for
whoever is looking. An image model made both of them, and the coats they wear are ours: sewn, measured
and lit in Blender by the scripts in [`../garments`](../garments) and [`../puffers`](../puffers).

They are examples of what a closet looks like, and not of what Clothsy can do. **Clothsy made none of
these pictures**, and every page that shows one says that the people are AI-made and the coats 3D.

| File | What it is |
| --- | --- |
| `volunteer.jpg`, `visitor.jpg` | The two portraits, as the image model made them |
| `cut.py` | Cuts them out of their wall |
| `legs.py` | The portraits end at the knee. This takes the hands away from the trousers and carries the cloth on, down to the edge of the picture |
| `layers.py` | Renders each coat once more, in layers: the whole coat, what lies in front of the neck, and its shadow on the wall |
| `wear.py` | Puts it all together: wall, shadow, legs, coat, hands, head, collar |

The coat is never touched: what a picture shows is the coat as it was sewn in 3D, at its own size. One
picture is wrong on purpose: `olive-parka-wrong` is dyed, for whoever practises checking. No child is in
any of these pictures, and the children's coats are shown without anybody.

## The portraits

Made on December 26, 2026 with [Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) by
Tongyi-MAI (Apache-2.0). No photo of anybody went in, and no name was in the text. What it was asked for:

`volunteer.jpg`, seed 11, 1536 by 2048, 9 steps:

> Photograph of a volunteer at a small-town clothing closet, a 60-year-old woman with short silver-
> grey hair, light brown skin, laugh lines and visible skin texture, no make-up, a warm slight
> smile, looking straight into the camera. She wears a plain light grey crew-neck t-shirt and
> straight dark blue jeans. She stands upright and faces the camera squarely, both arms hanging
> relaxed at her sides and a little away from her body, both hands empty and visible. Behind her is
> one plain matte sky-blue painted wall, evenly lit, with nothing on it. Soft window light from the
> front left, a soft shadow on the wall to the right. The camera stands well back: the picture shows
> her from above the head all the way down to the middle of the shins, with a clear strip of empty
> wall above the head and wide empty wall on both sides, so she takes up only the middle third of
> the width. Straight on at waist height, 70 mm lens, everything sharp, natural colours,
> unretouched, documentary photograph.

`visitor.jpg`, seed 21, 1152 by 1536, 9 steps:

> Photograph of an ordinary 38-year-old man with dark brown skin, short black hair and a short
> beard, visible skin texture, relaxed neutral expression with a hint of a smile, looking straight
> into the camera. He wears a plain white crew-neck t-shirt and black jeans. He stands upright and
> faces the camera squarely, both arms hanging relaxed at his sides and a little away from his body,
> both hands empty and visible. Behind him is one plain matte pale sage-green painted wall, evenly
> lit, with nothing on it. Soft window light from the front left, his soft shadow falls on the wall
> to the right. Three-quarter length, framed from a hand's width above his head to just below his
> knees, centred, straight on at chest height, 50 mm lens, natural colours, sharp, unretouched,
> documentary portrait.

## Again

Once for each coat, and once with `empty` for the bare wall:

```powershell
blender -b --factory-startup --python art/people/layers.py -- camel-overcoat
```

```powershell
python art/people/legs.py
```

```powershell
python art/people/wear.py volunteer bare camel-overcoat charcoal-herringbone denim-sherpa green-plaid long-black-puffer navy-peacoat olive-parka rust-puffer
```

The same line with `visitor` makes the other half. Then `npm run practice:build` measures the new files.
Needs Blender 5.3 and Python with NumPy, SciPy, OpenCV and Pillow. The layers and the cut-outs go to
`build/`, which Git leaves alone.
