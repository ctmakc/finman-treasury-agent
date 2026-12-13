import json, sys, pathlib
from kokoro_onnx import Kokoro
import soundfile as sf
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
only = set(sys.argv[2:])
k = Kokoro('/data/models/tts/kokoro-v1.0.onnx', '/data/models/tts/voices-v1.0.bin')
dpath = out / 'durations.json'
meta = {m['id']: m for m in json.load(open(dpath))} if dpath.exists() else {}
for s in json.load(open('script.json')):
    if only and s['id'] not in only: continue
    a, sr = k.create(s['say'], voice='am_michael', speed=1.06, lang='en-us')
    sf.write(out / f"{s['id']}.wav", a, sr)
    meta[s['id']] = {'id': s['id'], 'dur': round(len(a) / sr, 3)}; print(s['id'], meta[s['id']]['dur'], flush=True)
order = [s['id'] for s in json.load(open('script.json'))]
json.dump([meta[i] for i in order], open(dpath, 'w'), indent=1)
print('total', round(sum(meta[i]['dur'] for i in order), 1))
