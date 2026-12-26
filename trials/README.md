# Live trial log

A small, honest record of real Clothsy try-ons. Nothing here is filled in for you:
until you run live trials, the summary says "No live trials yet".

## Start a log

```powershell
Copy-Item trials/trials.template.csv trials/trials.csv
```

Add one row per attempt, including the ones that fail.

| Column | What to write |
| --- | --- |
| `case_id` | A made-up id such as `P1-A`. Never a name, initials, or anything that identifies a person. |
| `date` | The day, `2026-12-24`. |
| `mode` | `fresh` for a new live request. `replay` for anything shown from a saved file or a cached result. |
| `garment` | A plain description, such as `camel overcoat`. No link, no file name. |
| `outcome` | `success` or `failure`. |
| `click_to_visible_s` | Seconds from "I am 18 or older and I agree" to the picture. The app prints them: "From tap to picture 19.2 s." For a coat on the volunteer, the seconds stand on the back of its tag. |
| `color_pattern` | `pass` or `fail`: do colour and pattern match the real coat? |
| `collar_cuffs` | `pass` or `fail`: do collar, cuffs and fastening look right? |
| `person_pose` | `pass` or `fail`: is the person and their pose preserved? |
| `no_artifacts` | `pass` if you see no obvious artifacts, `fail` if you do. |
| `notes` | A few words. What failed, or what the model missed. |

Leave a check empty if nobody reviewed it. Empty is not counted as a pass.

## Summarise

```powershell
npm run trials:summary
```

It prints completed over attempted, the median and 90th percentile of click-to-visible
time for successful fresh results only, the sample size, a small-sample warning under
10 timed results, each manual check as passed over reviewed, and every failure.
Replays are excluded from all figures.

The tool skips any row that seems to contain a link, an email address or a file path,
and tells you which row. The log should never point at someone's photo.
