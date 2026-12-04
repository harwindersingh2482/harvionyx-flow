"""Benchmark helper: transcribes fixtures with the local faster-whisper model
using the same decoding options as python/transcribe.py.
Usage: python scripts/bench/local_stt.py <audioDir> <outDir> [model] [ext]"""
import json, sys, time
from pathlib import Path
from faster_whisper import WhisperModel

audio, out = Path(sys.argv[1]), Path(sys.argv[2])
name = sys.argv[3] if len(sys.argv) > 3 else "base"
ext = sys.argv[4] if len(sys.argv) > 4 else ".webm"
out.mkdir(parents=True, exist_ok=True)
try:
    model = WhisperModel(name, device="cuda", compute_type="int8_float16")
    list(model.transcribe(str(next(audio.glob("*" + ext))), beam_size=1)[0])
except Exception:
    model = WhisperModel(name, device="cpu", compute_type="int8")
for path in sorted(audio.glob("*" + ext)):
    started = time.time()
    segments, info = model.transcribe(str(path), language="en", beam_size=5, word_timestamps=True, vad_filter=True, condition_on_previous_text=False)
    rows = [{"start": s.start, "end": s.end, "text": s.text, "avg_logprob": s.avg_logprob, "words": [{"word": w.word, "start": w.start, "end": w.end, "probability": w.probability} for w in (s.words or [])]} for s in segments]
    result = {"text": "".join(r["text"] for r in rows).strip(), "segments": rows, "words": [w for r in rows for w in r["words"]], "engine": "local", "model": name}
    (out / (path.stem + ".json")).write_text(json.dumps({"name": path.name, "ms": int((time.time() - started) * 1000), "result": result}), encoding="utf-8")
    print(path.name, int((time.time() - started) * 1000), "ms")
