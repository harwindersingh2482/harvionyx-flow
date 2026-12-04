"""Offline comparison of installed models on reviewed History examples."""
import argparse, json, os, subprocess, time
from pathlib import Path
from benchmark_dictation import errors, words

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('examples', nargs='+', type=Path)
    p.add_argument('--audio', type=Path, required=True)
    p.add_argument('--models', nargs='+', default=['base','small'])
    p.add_argument('--language', default='en')
    p.add_argument('--worker', type=Path, default=Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Harvionyx Flow/resources/whisper/HarvionyxWhisperWorker.exe')
    args = p.parse_args()
    env = dict(os.environ, HF_HUB_OFFLINE='1')
    env.setdefault('HARVIONYX_MODEL_DIR', str(Path(env['APPDATA'])/'harvionyx-flow/models'))
    clips = []
    for file in args.examples:
        sample = json.loads(file.read_text(encoding='utf-8-sig'))
        audio = (args.audio/sample['recording']).resolve(strict=True)
        ref = words(sample['transcript'])
        if not ref or audio.parent != args.audio.resolve() or not audio.is_file():
            raise ValueError('Expected a non-empty reference and a recording in the audio folder')
        clips.append((audio,ref))
    for model in args.models:
        total = edits = 0
        start = time.monotonic()
        for audio,ref in clips:
            result = subprocess.run([str(args.worker),str(audio),model,args.language],env=env,
                                    capture_output=True,encoding='utf-8',check=True,timeout=600)
            text = json.loads(result.stdout.strip().splitlines()[-1])['text']
            edits += errors(ref,words(text))
            total += len(ref)
        print(f'{model}: {edits}/{total} word edits, WER {100*edits/total:.1f}%, {time.monotonic()-start:.2f}s including worker startup',flush=True)

if __name__ == '__main__':
    main()
