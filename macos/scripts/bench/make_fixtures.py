"""Builds SYNTHETIC pause fixtures: Windows text-to-speech parts joined with
exact, known silences plus a noise floor, encoded like a real dictation
(WebM/Opus 64 kbit/s mono). Output: benchmarks/fixtures/*.webm + manifest.json.

Usage: python scripts/bench/make_fixtures.py
"""
import json, subprocess, sys, wave, hashlib
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "benchmarks" / "fixtures"
PARTS = OUT / "_parts"
RATE = 16000
LEAD, TAIL = 0.45, 0.6

TTS = r"""
param($Voice,$Text,$Path)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice($Voice)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($Path,$fmt)
$s.Speak($Text)
$s.Dispose()
"""


def speak(voice, text):
    PARTS.mkdir(parents=True, exist_ok=True)
    path = PARTS / (hashlib.sha1(f"{voice}|{text}".encode()).hexdigest()[:16] + ".wav")
    if not path.exists():
        script = PARTS / "tts.ps1"
        script.write_text(TTS, encoding="utf-8")
        subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), voice, text, str(path)], check=True)
    with wave.open(str(path), "rb") as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    loud = np.flatnonzero(np.abs(samples) > 0.01)
    # Trim the synthesiser's own padding so every gap is exactly as specified.
    return samples[max(0, loud[0] - 160): loud[-1] + 160]


def noise(count, dbfs, rng):
    white = rng.standard_normal(count).astype(np.float32)
    # Gentle low-pass: room noise is mostly low frequency.
    shaped = np.convolve(white, np.ones(8) / 8, mode="same")
    shaped /= np.sqrt(np.mean(shaped ** 2))
    return shaped * (10 ** (dbfs / 20))


def build(fixture, voice, noise_db, rng):
    chunks = [np.zeros(int(LEAD * RATE), dtype=np.float32)]
    cursor = LEAD
    parts = []
    for part in fixture["parts"]:
        audio = speak(voice, part["t"])
        start = cursor
        cursor += len(audio) / RATE
        parts.append({"text": part["t"], "start": round(start, 3), "end": round(cursor, 3), "gap": part.get("gap", 0), "brk": bool(part.get("brk")), "strict": bool(part.get("strict"))})
        chunks.append(audio)
        gap = part.get("gap", 0)
        if gap:
            chunks.append(np.zeros(int(gap * RATE), dtype=np.float32))
            cursor += gap
    chunks.append(np.zeros(int(TAIL * RATE), dtype=np.float32))
    signal = np.concatenate(chunks)
    signal = signal * 0.6 + noise(len(signal), noise_db, rng)
    return np.clip(signal, -1, 1), parts


def main():
    spec = json.loads((ROOT / "scripts" / "bench" / "fixtures.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(20261203)
    manifest = []
    for fixture in spec["fixtures"]:
        for voice in spec["voices"]:
            levels = [-52] + ([-34] if fixture["id"] in spec["noisy"] else [])
            for level in levels:
                tag = voice.split()[1].lower()
                name = f"{fixture['id']}_{tag}" + ("_noisy" if level > -40 else "")
                signal, parts = build(fixture, voice, level, rng)
                wav = OUT / f"{name}.wav"
                with wave.open(str(wav), "wb") as w:
                    w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
                    w.writeframes((signal * 32767).astype(np.int16).tobytes())
                webm = OUT / f"{name}.webm"
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libopus", "-b:a", "64k", "-ac", "1", str(webm)], check=True)
                manifest.append({"name": name, "id": fixture["id"], "split": fixture["split"], "voice": voice, "noiseDb": level, "seconds": round(len(signal) / RATE, 2), "kind": "synthetic-tts", "parts": parts})
                print(name, round(len(signal) / RATE, 1), "s")
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    print(len(manifest), "fixtures")


if __name__ == "__main__":
    sys.exit(main())
