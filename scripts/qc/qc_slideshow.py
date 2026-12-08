"""Measured anti-slideshow gate (director/QC.md): does the finished video move, or is it a slide deck?

    python tools/qc_slideshow.py final/<name>.mp4 [--json qc/slideshow.json] [--ignore-bottom 0.22]

Exit code 0 = pass, 1 = FAIL (rework before the owner sees it), 2 = could not read the video.
Stdlib + ffmpeg only. The caption band (bottom of the frame) is ignored so word-by-word captions do not
count as motion. Measured on small grey frames (long side 192 px for motion, 96 px for the rest, aspect
kept), so it sees layout, light and movement, not fine text.

Checks (thresholds calibrated on 2026-11-09 against an 86 s one-skill blueprint explainer the owner judged
a slideshow, and against explainer videos the owner accepted):
  motion    mean share of the picture that changes between frames 0.25 s apart        >= 0.025
  hold      longest stretch the picture stays the same (mean grey diff < 12 at 1 fps) <= 30 s
  held      share of the runtime spent in holds longer than 12 s                       <= 0.6
  variety   mean difference between frames 3 s apart or more (videos >= 45 s only)     >= 15
  empty     share of seconds where < 20 % of the picture has any detail                <= 0.25 (warning only)
"""
import argparse
import json
import statistics
import subprocess
import sys
from pathlib import Path

import shutil


def _exe(name):
    return shutil.which(name) or name

FPS = 4
LIMITS = {"motion": 0.025, "hold_s": 30, "held_share": 0.6, "variety": 15, "variety_min_s": 45, "empty_share": 0.25}


def grey_frames(path, fps, w, h, ignore_bottom):
    try:
        raw = subprocess.run([_exe("ffmpeg"), "-v", "error", "-nostdin", "-i", str(path), "-vf",
                              f"fps={fps},scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"],
                             capture_output=True, check=True).stdout
    except subprocess.CalledProcessError as e:
        raise SystemExit(f"cannot read {path}: {e.stderr.decode(errors='replace')[-300:]}")
    n = w * h
    keep = w * int(h * (1 - ignore_bottom))
    return [raw[i:i + keep] for i in range(0, len(raw) - n + 1, n)]


def sample_size(width, height, long_side):
    """Even-sized grey frame with the video's aspect, long side = long_side."""
    if width >= height:
        return long_side, max(2, round(long_side * height / width / 2) * 2)
    return max(2, round(long_side * width / height / 2) * 2), long_side


def mean_diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


def changed_share(a, b):
    return sum(1 for x, y in zip(a, b) if abs(x - y) > 10) / len(a)


def detail_share(f, w, rows, nx, ny):
    cw, ch = w // nx, rows // ny
    busy = 0
    for cy in range(ny):
        for cx in range(nx):
            px = [f[(cy * ch + y) * w + cx * cw + x] for y in range(ch) for x in range(cw)]
            busy += statistics.pstdev(px) > 6
    return busy / (nx * ny)


def holds(frames, thr=12):
    """Stretches (start_s, length_s) where every frame stays within `thr` of the stretch's first frame (1 fps)."""
    out, i = [], 0
    while i < len(frames):
        j = i + 1
        while j < len(frames) and mean_diff(frames[i], frames[j]) < thr:
            j += 1
        out.append((i, j - i))
        i = j
    return out


def measure(path, ignore_bottom=None):
    path = Path(path)
    probe = subprocess.run([_exe("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                            "stream=width,height", "-of", "csv=p=0", str(path)], capture_output=True, text=True)
    try:
        vw, vh = (int(x) for x in probe.stdout.strip().split(",")[:2])
    except ValueError:
        raise SystemExit(f"cannot read {path}")
    if ignore_bottom is None:
        ignore_bottom = 0.3 if vh > vw else 0.22
    fast = grey_frames(path, FPS, *sample_size(vw, vh, 192), ignore_bottom)
    if len(fast) < FPS * 2:
        raise SystemExit(f"{path}: too short to judge")
    dur = len(fast) / FPS
    motion = statistics.mean(changed_share(a, b) for a, b in zip(fast, fast[1:]))
    w, h = sample_size(vw, vh, 96)
    slow = grey_frames(path, 1, w, h, ignore_bottom)
    rows = len(slow[0]) // w
    nx, ny = (12, 6) if vw >= vh else (6, 12)
    hs = holds(slow)
    long_holds = [(s, n) for s, n in hs if n > 12]
    longest = max(n for _, n in hs)
    held = sum(n for _, n in long_holds) / len(slow)
    thumbs = slow[::3]
    pairs = [mean_diff(thumbs[i], thumbs[j]) for i in range(len(thumbs)) for j in range(i + 1, len(thumbs))]
    variety = statistics.mean(pairs) if pairs else 0.0
    empty = sum(detail_share(f, w, rows, nx, ny) < 0.2 for f in slow) / len(slow)

    checks = [
        ("motion", round(motion, 4), motion >= LIMITS["motion"], True,
         "the picture barely moves: add camera moves, a living background, build elements phrase by phrase (rule 4)"),
        ("hold_s", longest, longest <= LIMITS["hold_s"], True,
         "one picture stays on screen too long: cut to a new shot or move the camera/world (rules 1, 2)"),
        ("held_share", round(held, 2), held <= LIMITS["held_share"], True,
         "most of the video is long static holds: this reads as slides; re-cast inserts or rework scenes (rule 1)"),
    ]
    if dur >= LIMITS["variety_min_s"]:
        checks.append(("variety", round(variety, 1), variety >= LIMITS["variety"], True,
                       "every frame looks alike (same background, same layout): change shot types, scale and "
                       "framing across beats; consider an insert skill (rules 1, 5, 6)"))
    checks.append(("empty_share", round(empty, 2), empty <= LIMITS["empty_share"], False,
                   "many near-empty frames: the subject should fill the frame (rule 6)"))
    fails = [c for c in checks if not c[2] and c[3]]
    return {
        "video": str(path), "duration_s": round(dur, 1), "ignore_bottom": ignore_bottom,
        "verdict": "FAIL" if fails else "pass",
        "checks": [{"name": n, "value": v, "limit": LIMITS[n], "ok": ok, "gate": gate, "fix": None if ok else fix}
                   for n, v, ok, gate, fix in checks],
        "long_holds": [{"start_s": s, "end_s": s + n, "length_s": n} for s, n in sorted(long_holds, key=lambda x: -x[1])],
    }


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--json", help="write the report here (e.g. qc/slideshow.json)")
    ap.add_argument("--ignore-bottom", type=float, help="share of the frame height to ignore at the bottom "
                    "(caption band; default 0.22 landscape, 0.3 portrait)")
    a = ap.parse_args(argv)
    try:
        r = measure(a.video, a.ignore_bottom)
    except SystemExit as e:
        print(e, file=sys.stderr)
        return 2
    for c in r["checks"]:
        mark = "ok  " if c["ok"] else ("FAIL" if c["gate"] else "warn")
        print(f"[{mark}] {c['name']:<12} {c['value']:<8} (limit {c['limit']})" + (f"  -> {c['fix']}" if c["fix"] else ""))
    for h in r["long_holds"][:5]:
        print(f"       hold {h['start_s']}-{h['end_s']} s ({h['length_s']} s)")
    print(f"slideshow gate: {r['verdict']}  ({r['duration_s']} s)")
    if a.json:
        Path(a.json).parent.mkdir(parents=True, exist_ok=True)
        Path(a.json).write_text(json.dumps(r, indent=1) + "\n", encoding="utf-8")
    return 1 if r["verdict"] == "FAIL" else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
