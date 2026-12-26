"""Render one after another, never with more than 6 threads. A computer with a queue for heavy work next to this project gets them through that.

python render.py <workdir> <job> [<job> ...] [-- extra arguments for bl_render.py]
A job is the name of a .json in the work folder: mitten-l, hanger, rail, ...
"""
import os
import subprocess
import sys

BLENDER = "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HERE = os.path.dirname(os.path.abspath(__file__)).replace("\\", "/")
QUEUE = os.path.normpath(HERE + "/../../../HardwareQueue/hwq.py")


def one(work, name, threads, extra):
    r = subprocess.run([BLENDER, "-b", "--factory-startup", "--python", HERE + "/bl_render.py", "--", "%s/%s.json" % (work, name),
                        "--threads", threads, *extra], capture_output=True, text=True, errors="replace")
    keep = [l for l in (r.stdout + r.stderr).splitlines() if l.startswith(("scene ready", "rendered")) or "Error" in l or "Traceback" in l]
    print(name, "|", " | ".join(keep), flush=True)
    return r.returncode


if __name__ == "__main__":
    a = sys.argv[1:]
    extra = a[a.index("--") + 1:] if "--" in a else []
    a = a[:a.index("--")] if "--" in a else a
    if a[0] == "--inside":                                # already running inside the queue
        threads, work, jobs = a[1], a[2], a[3:]
        sys.exit(max(one(work, j, threads, extra) for j in jobs))
    work, jobs = os.path.abspath(a[0]).replace("\\", "/"), a[1:]
    if not os.path.exists(QUEUE):
        sys.exit(max(one(work, j, str(min(6, os.cpu_count() or 1)), extra) for j in jobs))
    sys.exit(subprocess.run([sys.executable, QUEUE, "run", "--owner", "SameTag", "--name", "props " + " ".join(jobs), "--cpu", "2-6", "--",
                             sys.executable, HERE + "/render.py", "--inside", "{cpus}", work, *jobs, *(["--", *extra] if extra else [])]).returncode)
