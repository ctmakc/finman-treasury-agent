"""Builds the final demo: cut the take at the green sync flash, lay the narration on
scene starts, burn pop-in subtitles (ASS) and write an SRT for YouTube.
usage: python3 build.py <take dir> <tts dir> <out.mp4>"""
import json, pathlib, subprocess, sys, re

TAKE, TTS, OUT = map(pathlib.Path, sys.argv[1:4])
HERE = pathlib.Path(__file__).parent
script = {s["id"]: s for s in json.load(open(HERE / "script.json"))}
dur = {d["id"]: d["dur"] for d in json.load(open(TTS / "durations.json"))}
sc = json.load(open(TAKE / "scenes.json"))


def flash_end() -> float:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(TAKE / "raw.mp4"), "-vf", "fps=30,scale=32:18",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    fs = 32 * 18 * 3
    last = None
    for i in range(len(raw) // fs):
        f = raw[i * fs:(i + 1) * fs]
        r, g, b = (sum(f[k::3]) / (fs / 3) for k in range(3))
        if g > 200 and r < 60 and b < 60:
            last = i / 30
        elif last is not None:
            break
    if last is None:
        sys.exit("no sync flash found")
    return last + 1 / 30


def ts(t: float, srt=False) -> str:
    h, m, s = int(t // 3600), int(t % 3600 // 60), t % 60
    return f"{h:02}:{m:02}:{s:06.3f}".replace(".", ",") if srt else f"{h}:{m:02}:{s:05.2f}"


def chunks(text: str, limit=58):
    words, out, cur = text.split(), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > limit:
            out.append(cur); cur = w
        else:
            cur = f"{cur} {w}".strip()
        if re.search(r"[.?!]$", w) and len(cur) > 24:
            out.append(cur); cur = ""
    if cur:
        out.append(cur)
    return out


t0 = flash_end()
total = sc["total"] + 0.3
print(f"flash ends at {t0:.2f}s, length {total:.1f}s")

ass = ["[Script Info]", "ScriptType: v4.00+", "PlayResX: 1920", "PlayResY: 1080", "WrapStyle: 0", "",
       "[V4+ Styles]",
       "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
       "Style: Sub,DejaVu Sans,42,&H00FFFFFF,&H00FFFFFF,&H00171A0F,&H20171A0F,1,0,0,0,100,100,0,0,3,18,0,2,200,200,54,1",
       "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
srt = []
inputs, delays = [], []
for i, s in enumerate(sc["scenes"]):
    sid, start = s["id"], s["start"] + 0.15
    inputs += ["-i", str(TTS / f"{sid}.wav")]
    delays.append(f"[{i + 1}:a]adelay={int(start * 1000)}:all=1[a{i}]")
    parts = chunks(script[sid].get("sub", script[sid]["say"]))
    weights = [max(14, len(p)) for p in parts]
    t = start
    for p, w in zip(parts, weights):
        d = dur[sid] * w / sum(weights)
        body = p.replace("{", "(").replace("}", ")")
        pop = "\\fad(80,60)\\fscx88\\fscy88\\t(0,160,\\fscx100\\fscy100)"
        ass.append(f"Dialogue: 0,{ts(t)},{ts(t + d)},Sub,,0,0,0,,{{{pop}}}{body}")
        srt.append(f"{len(srt) + 1}\n{ts(t, True)} --> {ts(t + d, True)}\n{p}\n")
        t += d

(TAKE / "subs.ass").write_text("\n".join(ass) + "\n", encoding="utf-8")
OUT.with_suffix(".srt").write_text("\n".join(srt), encoding="utf-8")
n = len(sc["scenes"])
filt = ";".join(delays) + ";" + "".join(f"[a{i}]" for i in range(n)) + f"amix=inputs={n}:normalize=0,loudnorm=I=-16:TP=-1.5[aud];" \
       f"[0:v]trim=start={t0:.3f}:duration={total:.3f},setpts=PTS-STARTPTS,ass={TAKE / 'subs.ass'},fade=t=out:st={total - 0.8:.2f}:d=0.8[v]"
cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(TAKE / "raw.mp4"), *inputs, "-filter_complex", filt,
       "-map", "[v]", "-map", "[aud]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
       "-r", "30", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-t", f"{total:.3f}", "-movflags", "+faststart", str(OUT)]
subprocess.run(cmd, check=True)
print("wrote", OUT)
